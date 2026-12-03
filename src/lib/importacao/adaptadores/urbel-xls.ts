/**
 * Adaptador URBEL / SUDECAP (Prefeitura de Belo Horizonte) — planilhas XLS
 * mensais da URBEL. Layout verificado no pacote 07/2026 (ver docs/LAYOUTS.md).
 *
 * Arquivos (reconhecidos pelo conteúdo, não pelo nome):
 *  - "TABELA MENSAL DE PREÇO UNITÁRIO" — serviços, "Onerada SEM BDI" e
 *    "Desonerada SEM BDI"; e a tabela do PTTS (Projeto Técnico de Trabalho
 *    Social, só onerada)
 *  - "TABELA MENSAL DE PREÇO DE INSUMOS" — insumos, "ONERADA" e "DESONERADA"
 *  - CPUs do PTTS ("Tabel de Preços do Mês") — componentes e consumos
 * Colunas das tabelas: CÓDIGO, ORIGEM, DESCRICAO, UND, VALOR. Linhas sem
 * unidade e sem valor são títulos de grupo ("01" capítulo, "01.02" grupo).
 *
 * Regras (nada é presumido nem recalculado):
 *  - Onerada = "sem desoneração"; desonerada = "com desoneração". Preços sem BDI.
 *  - Composição analítica (CPU) guardada como publicada (consumo por unidade);
 *    o preço do serviço é o da tabela. Componentes que não constam das
 *    tabelas do pacote (insumos da tabela geral da SUDECAP) entram sem preço.
 */
import { lerNumero } from "@/lib/calculo/decimal";
import type { ArquivoEntrada } from "../leitores/arquivo";
import type { Adaptador, Emissor, Identificacao } from "../tipos";

type Celula = string | number | boolean | null;
type Papel = "servicos" | "ptts" | "insumos" | "cpu";
type Reg = "SEM" | "COM";

const REGIME = { SEM: "SEM_DESONERACAO", COM: "COM_DESONERACAO" } as const;
const NOME_REGIME = { SEM: "Sem desoneração (onerada)", COM: "Com desoneração (desonerada)" } as const;
const NOME_PAPEL: Record<Papel, string> = { servicos: "Tabela de serviços", ptts: "Tabela do PTTS (trabalho social)", insumos: "Tabela de insumos", cpu: "CPUs do PTTS" };
const MESES = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
const RE_CODIGO = /^\d{2}(\.\d{2}){0,2}$/;

const txt = (v: Celula | undefined) => (v === null || v === undefined ? null : String(v).replace(/\s+/g, " ").trim() || null);
const norm = (v: Celula | undefined) => (txt(v) ?? "").normalize("NFC").toUpperCase();
const nomeArq = (a: ArquivoEntrada) => a.nome.split(/[\\/]/).pop()!.normalize("NFC");

interface Planilha { arquivo: ArquivoEntrada; nome: string; papel: Papel; regime: Reg | null; competencia: string; linhas: Celula[][] }

async function lerXls(a: ArquivoEntrada): Promise<Celula[][] | null> {
  const XLSX = await import("xlsx");
  try {
    const wb = XLSX.read(await a.bytes(), { type: "array", cellDates: false, cellFormula: false, cellHTML: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json<Celula[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
  } catch {
    return null;
  }
}

/** Reconhece a planilha pelo cabeçalho. null = não é do pacote URBEL. */
async function classificar(a: ArquivoEntrada): Promise<Planilha | null> {
  if (!/\.xls$/i.test(nomeArq(a))) return null;
  const l = await lerXls(a);
  if (!l || l.length < 4) return null;
  const titulo = norm(l[0]?.[2]);
  if (titulo.startsWith("TABELA MENSAL DE PREÇO")) {
    const m = /MÊS DE REFERÊNCIA:\s*(\d{2})\/(\d{2,4})/.exec(norm(l[1]?.[2]));
    if (!m) return null;
    const ano = m[2].length === 2 ? `20${m[2]}` : m[2];
    const reg = norm(l[2]?.[2]).startsWith("DESONERADA") ? "COM" : norm(l[2]?.[2]).startsWith("ONERADA") ? "SEM" : null;
    const insumos = titulo.includes("INSUMOS");
    const codigos = l.slice(4).map((x) => txt(x[0])).filter((c): c is string => !!c && RE_CODIGO.test(c));
    const ptts = !insumos && codigos.length > 0 && codigos.every((c) => c.startsWith("71"));
    return { arquivo: a, nome: nomeArq(a), papel: insumos ? "insumos" : ptts ? "ptts" : "servicos", regime: reg, competencia: `${ano}-${m[1]}`, linhas: l };
  }
  if (norm(l[1]?.[0]).startsWith("TABEL") && norm(l[2]?.[0]) === "CÓDIGO" && norm(l[2]?.[8]) === "CONSUMO") {
    const m = /^([A-ZÇ]+)\s*\/\s*(\d{4})$/.exec(norm(l[1]?.[4]));
    if (!m || !MESES.includes(m[1])) return null;
    return { arquivo: a, nome: nomeArq(a), papel: "cpu", regime: null, competencia: `${m[2]}-${String(MESES.indexOf(m[1]) + 1).padStart(2, "0")}`, linhas: l };
  }
  return null;
}

async function classificarTodos(arquivos: ArquivoEntrada[]): Promise<Planilha[]> {
  const out: Planilha[] = [];
  for (const a of arquivos) { const p = await classificar(a); if (p) out.push(p); }
  return out;
}

/** Linhas de uma tabela: itens (com unidade e valor) e títulos de grupo. */
function* tabela(p: Planilha): Generator<{ linha: number; codigo: string; origem: string | null; descricao: string | null; unidade: string | null; valor: Celula; capitulo: string | null; grupo: string | null }> {
  let capitulo: string | null = null;
  let grupo: string | null = null;
  for (let i = 4; i < p.linhas.length; i++) {
    const r = p.linhas[i];
    const codigo = txt(r[0]);
    if (!codigo || !RE_CODIGO.test(codigo)) continue;
    const unidade = txt(r[3]);
    const valor = r[4];
    if (!unidade && (valor === null || valor === "")) {
      // título: "01" = capítulo; "01.02" = grupo
      if (/^\d{2}$/.test(codigo)) { capitulo = `${codigo} ${txt(r[2]) ?? ""}`.trim(); grupo = null; } else grupo = `${codigo} ${txt(r[2]) ?? ""}`.trim();
      continue;
    }
    yield { linha: i + 1, codigo, origem: txt(r[1]), descricao: txt(r[2]), unidade, valor, capitulo, grupo };
  }
}

export const adaptadorUrbelXls: Adaptador = {
  id: "urbel-sudecap-xls",
  versao: "1.0.0",
  fonte: "URBEL",
  descricao: "URBEL/SUDECAP (Prefeitura de Belo Horizonte) — tabelas XLS de serviços, insumos, PTTS e CPUs",

  async identificar(arquivos, { uf }) {
    const ps = await classificarTodos(arquivos);
    if (!ps.length) return null;
    if (uf !== "MG") return { ok: false, motivo: "A tabela URBEL/SUDECAP é de Belo Horizonte: importe com a UF MG." };
    const comps = new Set(ps.map((p) => p.competencia));
    if (comps.size > 1) return { ok: false, motivo: `Planilhas de meses diferentes (${[...comps].join(", ")}).` };
    const semRegime = ps.find((p) => p.papel !== "cpu" && !p.regime);
    if (semRegime) return { ok: false, motivo: `${semRegime.nome}: não foi possível ler se é onerada ou desonerada (linha 3).` };
    const regimes = (["SEM", "COM"] as Reg[]).filter((r) => ps.some((p) => p.regime === r));
    if (!ps.some((p) => p.papel === "servicos" || p.papel === "ptts" || p.papel === "insumos")) {
      return { ok: false, motivo: "Envie as tabelas de serviços e/ou de insumos (as CPUs sozinhas não têm preço)." };
    }
    const dup = ps.find((p, i) => p.papel !== "cpu" && ps.findIndex((q) => q.papel === p.papel && q.regime === p.regime) !== i);
    if (dup) return { ok: false, motivo: `Duas planilhas de ${NOME_PAPEL[dup.papel].toLowerCase()} ${NOME_REGIME[dup.regime!].toLowerCase()}: envie só uma de cada.` };
    const tem = (papel: Papel, r: Reg) => ps.some((p) => p.papel === papel && p.regime === r);
    const competencia = [...comps][0];
    return {
      ok: true,
      identificacao: {
        adaptador: this.id,
        versao: this.versao,
        fonte: "URBEL",
        uf,
        competencia,
        layout: "URBEL/SUDECAP — Belo Horizonte: tabelas XLS de serviços, insumos e PTTS, e CPUs do PTTS",
        regimes: regimes.map((r) => ({ codigo: REGIME[r], nome: NOME_REGIME[r] })),
        arquivos: ps.map((p) => ({ nome: p.nome, papel: `${NOME_PAPEL[p.papel]}${p.regime ? ` — ${NOME_REGIME[p.regime].toLowerCase()}` : ""}` })),
        dataEmissao: null,
        observacoes: [
          "Preços sem BDI. Onerada = sem desoneração; desonerada = com desoneração.",
          ...regimes.flatMap((r) => [
            ...(!tem("servicos", r) ? [`Sem a tabela de serviços ${NOME_REGIME[r].toLowerCase()}.`] : []),
            ...(!tem("insumos", r) ? [`Sem a tabela de insumos ${NOME_REGIME[r].toLowerCase()}.`] : []),
          ]),
          ...(ps.some((p) => p.papel === "ptts") ? ["PTTS (trabalho social): publicado só na versão onerada (sem desoneração)."] : []),
          ...(ps.some((p) => p.papel === "cpu")
            ? ["CPUs do PTTS: composição guardada como publicada; insumos da tabela geral da SUDECAP que não vêm no pacote ficam sem preço."]
            : ["Sem a planilha de CPUs: os serviços entram só com o preço publicado."]),
        ],
      },
    };
  },

  async ler(arquivos, ident: Identificacao, emitir: Emissor) {
    const ps = await classificarTodos(arquivos);
    const escolhidos = new Set(ident.regimes.map((r) => r.codigo));
    const composicoes = new Set<string>();
    const insumos = new Set<string>();
    const comPreco = new Set<string>();

    // tabelas com preço (serviços, PTTS e insumos)
    for (const p of ps.filter((x) => x.papel !== "cpu")) {
      const regime = REGIME[p.regime!];
      if (!escolhidos.has(regime)) continue;
      const tipo = p.papel === "insumos" ? "INSUMO" : "COMPOSICAO";
      for (const l of tabela(p)) {
        const base = { arquivo: p.nome, planilha: null, linha: l.linha };
        (tipo === "INSUMO" ? insumos : composicoes).add(l.codigo);
        await emitir.item({
          ...base, tipo, codigo: l.codigo, descricao: l.descricao, unidade: l.unidade, grupo: l.grupo ?? l.capitulo,
          atributos: { ...(l.capitulo ? { "capítulo": l.capitulo } : {}), ...(l.origem ? { origem: l.origem } : {}), ...(p.papel === "ptts" ? { tabela: "PTTS — trabalho social" } : {}) },
          prioridade: 10,
        });
        const bruto = typeof l.valor === "number" ? String(l.valor) : txt(l.valor);
        const valor = lerNumero(bruto);
        if (bruto !== null && valor === null) await emitir.ocorrencia({ ...base, regra: "VALOR_INVALIDO", severidade: "ERRO", mensagem: `Preço não numérico para ${l.codigo}.`, valor: bruto });
        if (valor && !valor.isZero()) comPreco.add(l.codigo);
        await emitir.preco({ ...base, tipo, codigo: l.codigo, regime, valorTexto: bruto, valor: valor && !valor.isZero() ? valor.toString() : null });
      }
    }

    // CPUs (composição publicada: consumo por unidade do serviço)
    const semPreco = new Set<string>();
    for (const p of ps.filter((x) => x.papel === "cpu")) {
      let atual: string | null = null;
      let ordem = 0;
      for (let i = 3; i < p.linhas.length; i++) {
        const r = p.linhas[i];
        const c0 = txt(r[0]);
        const base = { arquivo: p.nome, planilha: null, linha: i + 1 };
        if (c0) {
          // linha do serviço (com unidade) ou título de grupo (sem unidade)
          atual = RE_CODIGO.test(c0) && txt(r[7]) ? c0 : null;
          ordem = 0;
          if (atual && !composicoes.has(atual)) {
            composicoes.add(atual);
            await emitir.item({ ...base, tipo: "COMPOSICAO", codigo: atual, descricao: txt(r[1]), unidade: txt(r[7]), grupo: null, prioridade: 30 });
            await emitir.ocorrencia({ ...base, regra: "CPU_SEM_PRECO", severidade: "AVISO", mensagem: `CPU ${atual} sem preço nas tabelas do pacote.` });
          }
          continue;
        }
        const codigo = txt(r[1]);
        if (!atual || !codigo) continue;
        if (!RE_CODIGO.test(codigo)) {
          await emitir.ocorrencia({ ...base, regra: "COMPONENTE_DESCONHECIDO", severidade: "ERRO", mensagem: `Componente "${codigo}" da CPU ${atual} fora do padrão.` });
          continue;
        }
        const ehComposicao = composicoes.has(codigo);
        if (!ehComposicao && !insumos.has(codigo)) {
          // insumo da tabela geral da SUDECAP (não vem no pacote): entra sem preço
          insumos.add(codigo);
          await emitir.item({ ...base, tipo: "INSUMO", codigo, descricao: txt(r[2]), unidade: txt(r[7]), grupo: "Insumo da tabela geral SUDECAP (não incluído no pacote)", prioridade: 30 });
        }
        if (!comPreco.has(codigo)) semPreco.add(codigo);
        const bruto = typeof r[9] === "number" ? String(r[9]) : txt(r[9]);
        const coef = lerNumero(bruto);
        ordem++;
        await emitir.componente({
          ...base, composicao: atual, regime: null, ordem, componenteTipo: ehComposicao ? "COMPOSICAO" : "INSUMO", componenteCodigo: codigo,
          coeficienteTexto: bruto, coeficiente: coef ? coef.toString() : null,
        });
      }
    }
    if (semPreco.size) {
      await emitir.ocorrencia({
        arquivo: ps.find((x) => x.papel === "cpu")?.nome, regra: "COMPONENTES_SEM_PRECO", severidade: "AVISO",
        mensagem: `${semPreco.size} componente(s) das CPUs sem preço no pacote (insumos da tabela geral da SUDECAP), ex.: ${[...semPreco].slice(0, 8).join(", ")}.`,
      });
    }
  },
};
