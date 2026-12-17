import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { SeloFonte } from "@/components/SeloFonte";
import { exigirUsuario } from "@/lib/auth/sessao";
import { executor } from "@/lib/banco/servidor";
import { formatarPreco } from "@/lib/formato/precos";
import { rotuloBase } from "@/lib/referencia/bases";
import { buscarItens } from "@/lib/referencia/busca";
import { parametrosSelecao, selecaoDeBases } from "@/lib/referencia/contexto-tela";
import { nomeFonte } from "@/lib/referencia/fontes";
import { cabecalhoItem } from "@/lib/referencia/item";
import { precificar, type ContextoPreco } from "@/lib/referencia/precificacao";
import { daOrganizacao } from "@/lib/organizacoes/escopo";
import type { InsumoExplodido } from "@/lib/tributos/calculo";
import { explodirComposicao } from "@/lib/tributos/explosao";
import { classificar } from "@/lib/tributos/perfis";
import { PainelIva } from "./PainelIva";

export const dynamic = "force-dynamic";
export const metadata = { title: "Teste — reforma tributária" };

type SP = Record<string, string | string[] | undefined>;

/**
 * Página de TESTE, visível só para o administrador geral, para conferência do
 * cálculo de IBS/CBS e créditos antes de liberá-lo aos demais usuários.
 */
export default async function TesteReformaTributaria({ searchParams }: { searchParams: Promise<SP> }) {
  const u = await exigirUsuario("CONSULTA");
  if (!u.administrador) notFound();
  const sp = await searchParams;
  const ex = await executor();
  const sel = await selecaoDeBases(ex, u, sp);
  const ctxUrl = parametrosSelecao(sel);
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 200) : "";
  const id = typeof sp.id === "string" && z.string().uuid().safeParse(sp.id).success ? sp.id : null;
  const hoje = new Date().toISOString().slice(0, 10);
  const ctx: ContextoPreco = { bases: sel.map((s) => ({ fonte: s.fonte, baseRevisaoId: s.base.revisaoId, regime: s.regime })), dataReferencia: hoje };

  const resultados = q
    ? (await buscarItens(ex, { texto: q, revisoes: sel.filter((s) => s.fonte !== "PROPRIA").map((s) => s.base.revisaoId), incluirProprios: true, organizacaoId: u.organizacaoId, limite: 30 })).itens
    : [];

  // item escolhido
  let painel: React.ReactNode = null;
  if (id) {
    const item = await cabecalhoItem(ex, id, sel.find((s) => s.fonte !== "PROPRIA")?.base.revisaoId);
    if (item && (!item.proprio || (await daOrganizacao(ex, "item_proprio", id, u.organizacaoId)))) {
      const preco = (await precificar(ex, [id], ctx)).get(id)!;
      const valor = preco.valor ? Number(preco.valor.toString()) : null;
      let iva: { insumos: InsumoExplodido[]; avisos: string[] };
      if (item.tipo === "COMPOSICAO") {
        iva = await explodirComposicao(ex, { itemId: id, fonte: item.fonte, oficial: item.oficial, composicaoVersaoId: item.proprio?.composicaoVersaoId ?? null }, ctx);
      } else {
        const { perfil, motivo } = classificar({ fonte: item.fonte, codigo: item.codigo, descricao: item.descricao, grupo: item.grupo, tipo: "INSUMO" });
        iva = { insumos: [{ chave: `${item.fonte}:${item.codigo}`, fonte: item.fonte, codigo: item.codigo, descricao: item.descricao, unidade: item.unidade, quantidade: 1, valor, perfil, motivoPerfil: motivo }], avisos: [] };
      }
      painel = (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center gap-2">
              <SeloFonte fonte={item.fonte} />
              <span className="text-sm text-slate-500">{item.tipo === "INSUMO" ? "Insumo" : "Composição / serviço"}</span>
              <Link href={`/consulta/item/${id}?${ctxUrl}`} className="ml-auto text-sm text-marca-700 underline">Abrir na consulta</Link>
            </div>
            <h2 className="mt-2 text-lg font-semibold"><span className="font-mono">{item.codigo}</span> — {item.descricao}</h2>
            <p className="mt-1 text-sm">
              Preço de referência: {preco.valor ? <strong>{formatarPreco(preco.valor.toFixed(4))}</strong> : <em className="text-amber-700">{preco.pendencia}</em>}
              {preco.referencia && <span className="text-slate-500"> — {preco.referencia}</span>}
            </p>
          </section>
          {iva.insumos.length > 0
            ? <PainelIva item={{ codigo: item.codigo, descricao: item.descricao, tipo: item.tipo, unidade: item.unidade }} insumos={iva.insumos}
                precoComposicao={item.tipo === "COMPOSICAO" ? valor : null} avisos={iva.avisos} />
            : <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">Não há insumos para calcular nesta base.</p>}
        </>
      );
    } else {
      painel = <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">Item não encontrado.</p>;
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Teste — reforma tributária (IBS, CBS e créditos)</h1>
        <p className="mt-1 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Página de teste, visível apenas para o administrador, para conferência antes da liberação aos usuários. Método e fontes em docs/REFORMA_TRIBUTARIA.md.
        </p>
      </div>

      <form className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm">
        <label className="flex flex-col gap-1">Código ou descrição
          <input name="q" defaultValue={q} className="w-72 rounded border border-slate-300 px-2 py-1" />
        </label>
        {sel.filter((s) => s.fonte !== "PROPRIA").map((s) => (
          <Fragment key={s.fonte}>
            <label className="flex flex-col gap-1">{nomeFonte(s.fonte)}
              <span className="flex gap-1">
                <select name={`b_${s.fonte}`} defaultValue={s.base.revisaoId} aria-label={`Competência ${nomeFonte(s.fonte)}`} className="rounded border border-slate-300 px-2 py-1">
                  {s.opcoes.map((b) => <option key={b.revisaoId} value={b.revisaoId}>{rotuloBase(b)}</option>)}
                </select>
                <select name={`r_${s.fonte}`} defaultValue={s.regime ?? ""} aria-label={`Regime ${nomeFonte(s.fonte)}`} className="rounded border border-slate-300 px-2 py-1">
                  {s.base.regimes.map((g) => <option key={g.codigo} value={g.codigo}>{g.nome}</option>)}
                </select>
              </span>
            </label>
          </Fragment>
        ))}
        {id && <input type="hidden" name="id" value={id} />}
        <button className="rounded-md bg-marca-600 px-4 py-1.5 font-medium text-white hover:bg-marca-700">Buscar</button>
      </form>

      {q && (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-medium">Resultados ({resultados.length})</h2>
          {resultados.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nenhum item encontrado.</p> : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {resultados.map((r) => (
                <li key={r.itemId} className="py-1.5">
                  <Link href={`/teste/reforma-tributaria?${ctxUrl}&q=${encodeURIComponent(q)}&id=${r.itemId}`} className={r.itemId === id ? "font-semibold text-marca-700" : "text-marca-700 underline"}>
                    <span className="font-mono">{r.codigo}</span>
                  </Link>{" "}
                  <span className="text-xs text-slate-500">{nomeFonte(r.fonte)} · {r.tipo === "COMPOSICAO" ? "composição" : "insumo"}</span> — {r.descricao}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {painel}
    </div>
  );
}
