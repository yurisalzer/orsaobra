"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  CENARIO_PADRAO, aliquotasDoAno, aproveitamentoDe, calcularInsumo, debitoServico, perfilEfetivo, totalizar, validarCenario,
  type Cenario, type InsumoExplodido,
} from "@/lib/tributos/calculo";
import { ANOS, REDUCAO_CONSTRUCAO_CIVIL, ROTULO_SITUACAO, TRANSICAO, type Ano } from "@/lib/tributos/parametros";
import { ORDEM_PERFIS, PERFIS, type Perfil } from "@/lib/tributos/perfis";

const CHAVE = "orca-iva-cenario-v1";
const brl = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "a definir" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`);

function lerCenario(): Cenario {
  try {
    const s = window.localStorage.getItem(CHAVE);
    return s ? validarCenario(JSON.parse(s)) : CENARIO_PADRAO;
  } catch {
    return CENARIO_PADRAO;
  }
}

export function PainelIva({ item, insumos, precoComposicao, avisos }: {
  item: { codigo: string; descricao: string; tipo: "INSUMO" | "COMPOSICAO"; unidade: string | null };
  insumos: InsumoExplodido[];
  precoComposicao: number | null;
  avisos: string[];
}) {
  const [cenario, setCenario] = useState<Cenario>(CENARIO_PADRAO);
  const [carregado, setCarregado] = useState(false);
  const [ano, setAno] = useState<Ano>(2027);
  const [selecionado, setSelecionado] = useState<string | null>(item.tipo === "INSUMO" ? insumos[0]?.chave ?? null : null);
  const [premissas, setPremissas] = useState(false);

  useEffect(() => { setCenario(lerCenario()); setCarregado(true); }, []);
  useEffect(() => {
    if (!carregado) return;
    try { window.localStorage.setItem(CHAVE, JSON.stringify(cenario)); } catch { /* armazenamento indisponível: segue só na sessão */ }
  }, [cenario, carregado]);

  const totais = useMemo(() => totalizar(insumos, item.tipo === "COMPOSICAO" ? precoComposicao : null, cenario), [insumos, precoComposicao, cenario, item.tipo]);
  const insumoSel = insumos.find((i) => i.chave === selecionado) ?? null;
  const mudar = (f: (c: Cenario) => Cenario) => setCenario((c) => f(c));
  const perfisUsados = [...new Set(insumos.map((i) => perfilEfetivo(i, cenario)))];

  return (
    <section aria-labelledby="titulo-iva" className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="titulo-iva" className="font-medium">Reforma tributária — IBS, CBS e créditos (LC 214/2025)</h2>
        <label className="text-sm">Ano na lista{" "}
          <select value={ano} onChange={(e) => setAno(Number(e.target.value) as Ano)} className="rounded border border-slate-300 px-2 py-1" aria-label="Ano da coluna de crédito">
            {ANOS.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Simulação, não apuração fiscal. Os valores estão em R$ por {item.unidade ?? "unidade"} {item.tipo === "COMPOSICAO" ? "da composição" : "do insumo"}.
        Alíquotas ainda não fixadas aparecem como “a definir”; você pode informar estimativas próprias nas premissas.
      </p>
      {avisos.map((a) => <p key={a} className="mt-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">{a}</p>)}

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        {/* lista de insumos */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-slate-500">
                <th className="py-1 pr-2">Insumo</th><th className="py-1 pr-2">Perfil</th>
                <th className="py-1 pr-2 text-right">Valor</th><th className="py-1 text-right">Crédito {ano}</th>
              </tr>
            </thead>
            <tbody>
              {item.tipo === "COMPOSICAO" && (
                <tr className={`cursor-pointer border-b font-medium ${selecionado === null ? "bg-marca-50" : "hover:bg-slate-50"}`} onClick={() => setSelecionado(null)}>
                  <td className="py-1.5 pr-2" colSpan={2}>
                    <button type="button" className="text-left underline-offset-2 hover:underline" aria-pressed={selecionado === null}>Composição inteira ({insumos.length} insumos)</button>
                  </td>
                  <td className="py-1.5 pr-2 text-right">{brl(totais.find((t) => t.ano === ano)?.valor)}</td>
                  <td className="py-1.5 text-right">{brl(totais.find((t) => t.ano === ano)?.credito)}</td>
                </tr>
              )}
              {insumos.map((i) => {
                const r = calcularInsumo(i, ano, cenario);
                const perfil = perfilEfetivo(i, cenario);
                const sel = selecionado === i.chave;
                return (
                  <tr key={i.chave} className={`cursor-pointer border-b ${sel ? "bg-marca-50" : "hover:bg-slate-50"}`} onClick={() => setSelecionado(i.chave)}>
                    <td className="py-1.5 pr-2">
                      <button type="button" className="text-left underline-offset-2 hover:underline" aria-pressed={sel}>
                        <span className="font-mono text-xs">{i.codigo}</span> {i.descricao}
                      </button>
                    </td>
                    <td className="py-1.5 pr-2" onClick={(e) => e.stopPropagation()}>
                      <select
                        value={perfil}
                        aria-label={`Perfil de crédito de ${i.codigo}`}
                        onChange={(e) => {
                          const p = e.target.value as Perfil;
                          mudar((c) => {
                            const perfilInsumo = { ...c.perfilInsumo };
                            if (p === i.perfil) delete perfilInsumo[i.chave]; else perfilInsumo[i.chave] = p;
                            return { ...c, perfilInsumo };
                          });
                        }}
                        className={`max-w-[11rem] rounded border px-1 py-0.5 text-xs ${aproveitamentoDe(perfil, cenario) === null ? "border-amber-400 bg-amber-50" : "border-slate-300"}`}
                      >
                        {ORDEM_PERFIS.map((p) => <option key={p} value={p}>{PERFIS[p].rotulo}</option>)}
                      </select>
                    </td>
                    <td className="py-1.5 pr-2 text-right">{i.valor === null ? <em className="text-amber-700">sem preço</em> : brl(i.valor)}</td>
                    <td className="py-1.5 text-right">{brl(r.credito)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* detalhe do selecionado */}
        <aside aria-live="polite" className="self-start rounded-lg border border-slate-200 bg-slate-50 p-3 lg:sticky lg:top-20">
          {insumoSel ? <DetalheInsumo i={insumoSel} cenario={cenario} /> : <DetalheComposicao totais={totais} cenario={cenario} precoComposicao={precoComposicao} />}
        </aside>
      </div>

      <div className="mt-4 border-t border-slate-100 pt-3">
        <button type="button" onClick={() => setPremissas((v) => !v)} aria-expanded={premissas} className="text-sm text-marca-700 underline">
          {premissas ? "Ocultar premissas" : "Premissas da simulação"}
        </button>
        {premissas && <Premissas cenario={cenario} mudar={mudar} perfisUsados={perfisUsados} />}
      </div>
    </section>
  );
}

function Selo({ estimado, situacao }: { estimado: boolean; situacao?: string }) {
  if (estimado) return <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-900">estimativa</span>;
  if (situacao) return <span className="ml-1 rounded bg-slate-200 px-1 text-[10px] text-slate-700">{situacao}</span>;
  return null;
}

function DetalheInsumo({ i, cenario }: { i: InsumoExplodido; cenario: Cenario }) {
  const perfil = perfilEfetivo(i, cenario);
  const aprov = aproveitamentoDe(perfil, cenario);
  const rs = ANOS.map((a) => calcularInsumo(i, a, cenario));
  return (
    <div className="text-sm">
      <p className="font-medium" data-titulo-detalhe><span className="font-mono text-xs">{i.codigo}</span> {i.descricao}</p>
      <p className="mt-1 text-xs text-slate-600">
        {i.fonte} · quantidade {i.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 6 })} {i.unidade ?? ""} · valor R$ {brl(i.valor)}
      </p>
      <p className="mt-1 text-xs text-slate-600">
        Perfil: <strong>{PERFIS[perfil].rotulo}</strong> — aproveitamento {aprov === null ? <strong className="text-amber-700">não informado</strong> : `${aprov}%`}.
        {" "}{PERFIS[perfil].fundamento}. <span className="text-slate-500">Classificação automática: {i.motivoPerfil}.</span>
      </p>
      <TabelaAnos linhas={rs.map((r) => ({ ano: r.ano, a: r.aliquotas, cbs: r.cbs, ibs: r.ibs, iva: r.iva, credito: r.credito }))} />
      {rs.some((r) => r.icmsIssRestante > 0) && <p className="mt-2 text-xs text-slate-500">Descontado o ICMS/ISS que ainda existe em cada ano (premissa informada).</p>}
    </div>
  );
}

function DetalheComposicao({ totais, cenario, precoComposicao }: { totais: ReturnType<typeof totalizar>; cenario: Cenario; precoComposicao: number | null }) {
  const pend = totais[0]?.pendentes ?? 0;
  return (
    <div className="text-sm">
      <p className="font-medium" data-titulo-detalhe>Composição inteira</p>
      <p className="mt-1 text-xs text-slate-600">IBS e CBS embutidos nos insumos e crédito que geram, por ano.</p>
      {pend > 0 && <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">{pend} insumo(s) sem preço ou com aproveitamento não informado entram com crédito zero.</p>}
      <TabelaAnos linhas={totais.map((t) => ({ ano: t.ano, a: t.aliquotas, cbs: t.cbs, ibs: t.ibs, iva: t.iva, credito: t.credito }))} />
      {precoComposicao !== null && (
        <>
          <h4 className="mt-3 text-xs font-medium text-slate-700">Na prestação do serviço (preço sem BDI R$ {brl(precoComposicao)})</h4>
          <p className="text-xs text-slate-500">
            Alíquotas reduzidas em {REDUCAO_CONSTRUCAO_CIVIL.valor}% ({REDUCAO_CONSTRUCAO_CIVIL.fundamento})
            {cenario.obraPublica ? " e pelo redutor das compras públicas (art. 472)" : ""}.
          </p>
          <table className="mt-1 w-full text-xs">
            <thead><tr className="text-left text-slate-500"><th>Ano</th><th className="text-right">Alíq. efetiva</th><th className="text-right">IBS+CBS devidos</th><th className="text-right">Crédito</th><th className="text-right">Saldo a pagar</th></tr></thead>
            <tbody>
              {totais.map((t) => {
                const d = t.debito ?? debitoServico(precoComposicao, t.ano, cenario);
                return (
                  <tr key={t.ano} className="border-t border-slate-200">
                    <td>{t.ano}</td>
                    <td className="text-right">{d ? pct(Number(d.aliquotaEfetiva.toFixed(4))) : "a definir"}</td>
                    <td className="text-right">{brl(d?.total)}</td>
                    <td className="text-right">{brl(t.credito)}</td>
                    <td className="text-right font-medium">{brl(t.saldo)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

function TabelaAnos({ linhas }: { linhas: { ano: Ano; a: ReturnType<typeof aliquotasDoAno>; cbs: number | null; ibs: number | null; iva: number | null; credito: number | null }[] }) {
  return (
    <table className="mt-2 w-full text-xs">
      <thead>
        <tr className="text-left text-slate-500">
          <th>Ano</th><th className="text-right">CBS</th><th className="text-right">IBS</th><th className="text-right">IVA</th><th className="text-right">Crédito</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => (
          <Fragment key={l.ano}>
            <tr className="border-t border-slate-200">
              <td rowSpan={2} className="align-top font-medium">{l.ano}</td>
              <td className="text-right text-slate-500">{pct(l.a.cbs)}<Selo estimado={l.a.cbsEstimada} /></td>
              <td className="text-right text-slate-500">{pct(l.a.ibs)}<Selo estimado={l.a.ibsEstimada} /></td>
              <td className="text-right text-slate-500">{l.a.cbs !== null && l.a.ibs !== null ? pct(Number((l.a.cbs + l.a.ibs).toFixed(4))) : "a definir"}</td>
              <td />
            </tr>
            <tr>
              <td className="text-right">{brl(l.cbs)}</td><td className="text-right">{brl(l.ibs)}</td><td className="text-right">{brl(l.iva)}</td>
              <td className="text-right font-medium text-emerald-800">{brl(l.credito)}</td>
            </tr>
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

function Premissas({ cenario, mudar, perfisUsados }: { cenario: Cenario; mudar: (f: (c: Cenario) => Cenario) => void; perfisUsados: Perfil[] }) {
  const num = (s: string) => (s.trim() === "" ? undefined : Number(s.replace(",", ".")));
  const setPorPerfil = (campo: "aproveitamento" | "icmsIss", p: Perfil, s: string) => mudar((c) => {
    const o = { ...c[campo] };
    const v = num(s);
    if (v === undefined || !Number.isFinite(v) || v < 0 || v > 100) delete o[p]; else o[p] = v;
    return { ...c, [campo]: o };
  });
  const setEstimativa = (ano: Ano, k: "cbs" | "ibs" | "redutor", s: string) => mudar((c) => {
    const v = num(s);
    const e = { ...(c.estimativas[ano] ?? {}), [k]: v !== undefined && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null };
    return { ...c, estimativas: { ...c.estimativas, [ano]: e } };
  });
  const entrada = "w-20 rounded border border-slate-300 px-1 py-0.5 text-right";
  return (
    <div className="mt-3 space-y-4 text-sm">
      <p className="text-xs text-slate-500">As premissas ficam salvas neste navegador e valem para todas as composições.</p>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2">Preço de referência
          <select value={cenario.modoPreco} onChange={(e) => mudar((c) => ({ ...c, modoPreco: e.target.value === "SEM_IVA" ? "SEM_IVA" : "INCLUI_IVA" }))} className="rounded border border-slate-300 px-2 py-1">
            <option value="INCLUI_IVA">já inclui o IBS/CBS (crédito “por dentro”)</option>
            <option value="SEM_IVA">IBS/CBS somados por fora</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={cenario.obraPublica} onChange={(e) => mudar((c) => ({ ...c, obraPublica: e.target.checked }))} />
          Obra contratada pela administração pública (redutor do art. 472)
        </label>
      </div>

      <div>
        <h4 className="text-xs font-medium text-slate-700">Alíquotas por ano</h4>
        <table className="mt-1 text-xs">
          <thead><tr className="text-left text-slate-500"><th className="pr-3">Ano</th><th className="pr-3">CBS</th><th className="pr-3">IBS</th><th className="pr-3">Redutor compras públicas</th><th className="pr-3">ICMS/ISS restante</th></tr></thead>
          <tbody>
            {TRANSICAO.map((p) => (
              <tr key={p.ano} className="border-t border-slate-100 align-top">
                <td className="pr-3 font-medium">{p.ano}</td>
                {(["cbs", "ibs", "redutorComprasPublicas"] as const).map((k) => {
                  const o = p[k];
                  const campo = k === "redutorComprasPublicas" ? "redutor" : k;
                  return (
                    <td key={k} className="pr-3" title={o.fundamento}>
                      {o.valor !== null
                        ? <>{pct(o.valor)} <span className="text-slate-400">({ROTULO_SITUACAO[o.situacao]})</span></>
                        : <label className="flex items-center gap-1">
                            <input inputMode="decimal" aria-label={`Estimativa ${campo.toUpperCase()} ${p.ano}`} placeholder="estimar" className={entrada}
                              defaultValue={cenario.estimativas[p.ano]?.[campo] ?? ""} onBlur={(e) => setEstimativa(p.ano, campo, e.target.value)} />%
                          </label>}
                    </td>
                  );
                })}
                <td className="pr-3" title={p.remanescenteIcmsIss.fundamento}>{pct(p.remanescenteIcmsIss.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-slate-500">Passe o mouse sobre um valor para ver o fundamento. Valores oficiais não podem ser alterados; estimativas aparecem marcadas.</p>
      </div>

      <div>
        <h4 className="text-xs font-medium text-slate-700">Perfis de crédito (desta composição)</h4>
        <table className="mt-1 text-xs">
          <thead><tr className="text-left text-slate-500"><th className="pr-3">Perfil</th><th className="pr-3">Aproveitamento do crédito</th><th className="pr-3">ICMS/ISS embutido no preço de 2026</th></tr></thead>
          <tbody>
            {perfisUsados.map((p) => (
              <tr key={p} className="border-t border-slate-100" title={PERFIS[p].fundamento}>
                <td className="pr-3">{PERFIS[p].rotulo}</td>
                <td className="pr-3">
                  <input inputMode="decimal" aria-label={`Aproveitamento ${PERFIS[p].rotulo}`} className={entrada}
                    placeholder={PERFIS[p].aproveitamento === null ? "informar" : String(PERFIS[p].aproveitamento)}
                    defaultValue={cenario.aproveitamento[p] ?? ""} onBlur={(e) => setPorPerfil("aproveitamento", p, e.target.value)} />%
                </td>
                <td className="pr-3">
                  <input inputMode="decimal" aria-label={`ICMS/ISS ${PERFIS[p].rotulo}`} className={entrada} placeholder="não informado"
                    defaultValue={cenario.icmsIss[p] ?? ""} onBlur={(e) => setPorPerfil("icmsIss", p, e.target.value)} />%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-slate-500">
          Em branco, o aproveitamento segue a lei (quando ela define) e o ICMS/ISS embutido é considerado zero — nesse caso o crédito pode estar superestimado.
        </p>
      </div>
    </div>
  );
}
