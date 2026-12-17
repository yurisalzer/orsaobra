/**
 * Abre uma composição até os insumos (inclusive composições auxiliares), na
 * base e no regime selecionados, para a simulação do IBS/CBS. Usa a analítica
 * publicada pela fonte (ou a da composição própria) e a precificação do
 * sistema; nada é recalculado nem estimado aqui.
 */
import type { Executor } from "../banco/executor";
import { dec } from "../calculo/decimal";
import { analiticaOficial, linhasDaVersao, type LinhaAnalitica } from "../referencia/item";
import { precificar, type ContextoPreco } from "../referencia/precificacao";
import type { InsumoExplodido } from "./calculo";
import { classificar } from "./perfis";

interface Folha { itemId: string; quantidade: number; percentual: number; caminho: string }

const MAX_PROFUNDIDADE = 32;

export async function explodirComposicao(
  ex: Executor,
  raiz: { itemId: string; fonte: string; oficial: boolean; composicaoVersaoId: string | null },
  ctx: ContextoPreco,
): Promise<{ insumos: InsumoExplodido[]; avisos: string[] }> {
  const avisos: string[] = [];
  const folhas: Folha[] = [];
  const analiticas = new Map<string, LinhaAnalitica[] | null>();

  // dados de cada item: fonte, versão de composição própria
  const info = async (ids: string[]) => new Map((await ex.consulta<{ id: string; fonte: string; cv: string | null; proprio: boolean }>(
    `SELECT ir.id, f.codigo AS fonte, ip.composicao_versao_id AS cv, (ip.item_id IS NOT NULL) AS proprio
       FROM item_referencia ir JOIN fonte f ON f.id = ir.fonte_id LEFT JOIN item_proprio ip ON ip.item_id = ir.id
      WHERE ir.id = ANY($1::uuid[])`, [ids])).map((r) => [r.id, r]));

  const linhasDe = async (itemId: string, fonte: string, proprio: boolean, cv: string | null): Promise<LinhaAnalitica[] | null> => {
    if (analiticas.has(itemId)) return analiticas.get(itemId)!;
    let r: LinhaAnalitica[] | null = null;
    if (proprio) r = cv ? await linhasDaVersao(ex, cv, ctx.bases.find((b) => b.fonte !== "PROPRIA")?.baseRevisaoId ?? null) : null;
    else {
      const b = ctx.bases.find((x) => x.fonte === fonte);
      r = b ? (await analiticaOficial(ex, itemId, b.baseRevisaoId, b.regime))?.linhas ?? null : null;
    }
    analiticas.set(itemId, r);
    return r;
  };

  const descer = async (itemId: string, fonte: string, proprio: boolean, cv: string | null, fator: number, pilha: string[]) => {
    if (pilha.includes(itemId) || pilha.length > MAX_PROFUNDIDADE) { avisos.push("Composição com referência circular ou profunda demais: parte da árvore não foi aberta."); return; }
    const linhas = await linhasDe(itemId, fonte, proprio, cv);
    if (!linhas) {
      if (pilha.length === 0) avisos.push("A composição não tem analítica nesta base: o cálculo usa o preço publicado como um único item.");
      folhas.push({ itemId, quantidade: fator, percentual: 0, caminho: pilha.join(">") });
      return;
    }
    const meta = await info(linhas.filter((l) => l.tipo === "COMPOSICAO").map((l) => l.itemId));
    for (const l of linhas) {
      const q = Number(l.coeficiente) * fator;
      if (!Number.isFinite(q)) continue;
      if (l.tipo === "COMPOSICAO") {
        const m = meta.get(l.itemId);
        await descer(l.itemId, m?.fonte ?? l.fonte, m?.proprio ?? false, m?.cv ?? null, q, [...pilha, itemId]);
      } else {
        folhas.push({ itemId: l.itemId, quantidade: q, percentual: Number(l.percentual ?? 0) || 0, caminho: [...pilha, itemId].join(">") });
      }
    }
  };

  await descer(raiz.itemId, raiz.fonte, !raiz.oficial, raiz.composicaoVersaoId, 1, []);

  const ids = [...new Set(folhas.map((f) => f.itemId))];
  if (!ids.length) return { insumos: [], avisos };
  const [precos, dados] = await Promise.all([
    precificar(ex, ids, ctx),
    ex.consulta<{ id: string; fonte: string; tipo: "INSUMO" | "COMPOSICAO"; codigo: string; descricao: string; unidade: string | null; grupo: string | null }>(
      `SELECT ir.id, f.codigo AS fonte, ir.tipo::text AS tipo, ir.codigo, v.descricao, v.unidade, v.grupo
         FROM item_referencia ir JOIN fonte f ON f.id = ir.fonte_id
         JOIN LATERAL (SELECT iv.descricao, iv.unidade, iv.grupo FROM item_versao iv WHERE iv.item_id = ir.id ORDER BY iv.id DESC LIMIT 1) v ON true
        WHERE ir.id = ANY($1::uuid[])`, [ids]),
  ]);
  const porId = new Map(dados.map((d) => [d.id, d]));

  // soma as ocorrências do mesmo insumo (vários caminhos), mantendo o valor exato de cada uma
  const acum = new Map<string, InsumoExplodido>();
  for (const f of folhas) {
    const d = porId.get(f.itemId);
    if (!d) continue;
    const p = precos.get(f.itemId)?.valor ?? null;
    const valor = p === null ? null : Number(dec(p).times(f.quantidade).times(1 + f.percentual / 100).toString());
    const x = acum.get(f.itemId);
    if (x) {
      x.quantidade += f.quantidade;
      x.valor = x.valor === null || valor === null ? null : x.valor + valor;
      continue;
    }
    const { perfil, motivo } = classificar({ fonte: d.fonte, codigo: d.codigo, descricao: d.descricao, grupo: d.grupo, tipo: d.tipo });
    acum.set(f.itemId, {
      chave: `${d.fonte}:${d.codigo}`, fonte: d.fonte, codigo: d.codigo, descricao: d.descricao, unidade: d.unidade,
      quantidade: f.quantidade, valor, perfil, motivoPerfil: motivo,
    });
  }
  const insumos = [...acum.values()].sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1));
  return { insumos, avisos };
}
