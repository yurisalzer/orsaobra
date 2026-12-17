/**
 * Simulação do IBS/CBS embutidos nos insumos de uma composição e do crédito
 * que geram, ano a ano (2026–2033). Funções puras: a tela e os testes usam o
 * mesmo cálculo.
 *
 * Para cada insumo (valor V = coeficiente × preço, em R$ por unidade da composição):
 *   ICMS/ISS restante = V × carga informada × remanescente do ano (ADCT, art. 128)
 *   base              = V − ICMS/ISS restante   (÷ (1 + CBS + IBS) se o preço já inclui o IVA)
 *   CBS = base × CBS do ano; IBS = base × IBS do ano; IVA = CBS + IBS
 *   crédito           = IVA × aproveitamento do perfil
 * Débito do serviço (opcional):
 *   preço da composição × (CBS + IBS) × (1 − 50% — art. 261) × (1 − redutor de compras públicas, se obra pública)
 */
import { ANOS, REDUCAO_CONSTRUCAO_CIVIL, TRANSICAO, type Ano } from "./parametros";
import { PERFIS, type Perfil } from "./perfis";

export type ModoPreco = "INCLUI_IVA" | "SEM_IVA";

export interface Estimativa { cbs?: number | null; ibs?: number | null; redutor?: number | null }

export interface Cenario {
  /** O preço de referência já inclui o IBS/CBS (padrão) ou o IVA é somado por fora. */
  modoPreco: ModoPreco;
  /** Contratante é a administração pública (redutor do art. 472 no débito). */
  obraPublica: boolean;
  /** Estimativas do usuário para valores ainda não fixados (nunca substituem um valor oficial). */
  estimativas: Partial<Record<Ano, Estimativa>>;
  /** % de aproveitamento por perfil, quando diferente do padrão. */
  aproveitamento: Partial<Record<Perfil, number>>;
  /** % de ICMS/ISS embutido no preço de 2026, por perfil (premissa do usuário). */
  icmsIss: Partial<Record<Perfil, number>>;
  /** Perfil escolhido pelo usuário para um insumo ("FONTE:código"). */
  perfilInsumo: Record<string, Perfil>;
}

export const CENARIO_PADRAO: Cenario = { modoPreco: "INCLUI_IVA", obraPublica: false, estimativas: {}, aproveitamento: {}, icmsIss: {}, perfilInsumo: {} };

export interface InsumoExplodido {
  /** "FONTE:código" */
  chave: string;
  fonte: string;
  codigo: string;
  descricao: string;
  unidade: string | null;
  /** quantidade por unidade da composição (somada nos caminhos) */
  quantidade: number;
  /** R$ por unidade da composição; null = sem preço */
  valor: number | null;
  perfil: Perfil;
  motivoPerfil: string;
}

export interface Aliquotas {
  ano: Ano;
  cbs: number | null;
  ibs: number | null;
  redutor: number | null;
  remanescente: number;
  cbsEstimada: boolean;
  ibsEstimada: boolean;
  redutorEstimado: boolean;
}

export function aliquotasDoAno(ano: Ano, c: Cenario): Aliquotas {
  const p = TRANSICAO.find((x) => x.ano === ano)!;
  const e = c.estimativas[ano] ?? {};
  const pega = (oficial: number | null, est: number | null | undefined) =>
    oficial !== null ? { v: oficial, est: false } : est !== null && est !== undefined && Number.isFinite(est) ? { v: est, est: true } : { v: null, est: false };
  const cbs = pega(p.cbs.valor, e.cbs);
  const ibs = pega(p.ibs.valor, e.ibs);
  const red = pega(p.redutorComprasPublicas.valor, e.redutor);
  return { ano, cbs: cbs.v, ibs: ibs.v, redutor: red.v, remanescente: p.remanescenteIcmsIss.valor ?? 0, cbsEstimada: cbs.est, ibsEstimada: ibs.est, redutorEstimado: red.est };
}

export function perfilEfetivo(i: InsumoExplodido, c: Cenario): Perfil {
  return c.perfilInsumo[i.chave] ?? i.perfil;
}

export function aproveitamentoDe(perfil: Perfil, c: Cenario): number | null {
  const v = c.aproveitamento[perfil];
  return v !== undefined && Number.isFinite(v) ? v : PERFIS[perfil].aproveitamento;
}

export interface Resultado {
  ano: Ano;
  aliquotas: Aliquotas;
  /** R$ por unidade da composição; null quando a alíquota do ano não está definida */
  valor: number;
  icmsIssRestante: number;
  base: number | null;
  cbs: number | null;
  ibs: number | null;
  iva: number | null;
  credito: number | null;
  /** situações que limitam a leitura do resultado */
  avisos: string[];
}

export function calcularInsumo(i: InsumoExplodido, ano: Ano, c: Cenario): Resultado {
  const a = aliquotasDoAno(ano, c);
  const perfil = perfilEfetivo(i, c);
  const avisos: string[] = [];
  const valor = i.valor ?? 0;
  if (i.valor === null) avisos.push("sem preço na base selecionada");
  const carga = c.icmsIss[perfil];
  const restante = carga !== undefined && Number.isFinite(carga) ? valor * (carga / 100) * (a.remanescente / 100) : 0;
  const aprov = aproveitamentoDe(perfil, c);
  if (aprov === null) avisos.push("aproveitamento do perfil não informado (crédito zero)");
  if (a.cbs === null || a.ibs === null) {
    avisos.push(`alíquota de ${ano} ainda não fixada`);
    return { ano, aliquotas: a, valor, icmsIssRestante: restante, base: null, cbs: null, ibs: null, iva: null, credito: null, avisos };
  }
  const limpo = Math.max(0, valor - restante);
  const base = c.modoPreco === "INCLUI_IVA" ? limpo / (1 + (a.cbs + a.ibs) / 100) : limpo;
  const cbs = base * a.cbs / 100;
  const ibs = base * a.ibs / 100;
  const iva = cbs + ibs;
  return { ano, aliquotas: a, valor, icmsIssRestante: restante, base, cbs, ibs, iva, credito: iva * ((aprov ?? 0) / 100), avisos };
}

export interface Debito { cbs: number; ibs: number; total: number; aliquotaEfetiva: number }

/** IBS/CBS sobre a prestação do serviço (preço da composição, sem BDI). */
export function debitoServico(preco: number, ano: Ano, c: Cenario): Debito | null {
  const a = aliquotasDoAno(ano, c);
  if (a.cbs === null || a.ibs === null) return null;
  if (c.obraPublica && a.redutor === null) return null;
  const fator = (1 - REDUCAO_CONSTRUCAO_CIVIL.valor / 100) * (c.obraPublica ? 1 - (a.redutor ?? 0) / 100 : 1);
  const cbsAl = a.cbs * fator, ibsAl = a.ibs * fator;
  const base = c.modoPreco === "INCLUI_IVA" ? preco / (1 + (cbsAl + ibsAl) / 100) : preco;
  return { cbs: base * cbsAl / 100, ibs: base * ibsAl / 100, total: base * (cbsAl + ibsAl) / 100, aliquotaEfetiva: cbsAl + ibsAl };
}

export interface TotalAno {
  ano: Ano;
  aliquotas: Aliquotas;
  valor: number;
  icmsIssRestante: number;
  cbs: number | null;
  ibs: number | null;
  iva: number | null;
  credito: number | null;
  debito: Debito | null;
  saldo: number | null;
  pendentes: number;
}

export function totalizar(insumos: InsumoExplodido[], precoComposicao: number | null, c: Cenario): TotalAno[] {
  return ANOS.map((ano) => {
    const rs = insumos.map((i) => calcularInsumo(i, ano, c));
    const soma = (k: "cbs" | "ibs" | "iva" | "credito") => (rs.some((r) => r[k] === null) ? null : rs.reduce((s, r) => s + (r[k] ?? 0), 0));
    const credito = soma("credito");
    const debito = precoComposicao === null ? null : debitoServico(precoComposicao, ano, c);
    return {
      ano,
      aliquotas: aliquotasDoAno(ano, c),
      valor: rs.reduce((s, r) => s + r.valor, 0),
      icmsIssRestante: rs.reduce((s, r) => s + r.icmsIssRestante, 0),
      cbs: soma("cbs"), ibs: soma("ibs"), iva: soma("iva"), credito,
      debito,
      saldo: debito && credito !== null ? debito.total - credito : null,
      pendentes: insumos.filter((i) => i.valor === null || aproveitamentoDe(perfilEfetivo(i, c), c) === null).length,
    };
  });
}

/** Lê um cenário salvo, descartando chaves e valores desconhecidos. */
export function validarCenario(bruto: unknown): Cenario {
  const r = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const pct = (v: unknown, max = 100) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined);
  const perfis = Object.keys(PERFIS) as Perfil[];
  const porPerfil = (o: unknown) => {
    const out: Partial<Record<Perfil, number>> = {};
    if (o && typeof o === "object") for (const p of perfis) { const v = pct((o as Record<string, unknown>)[p]); if (v !== undefined) out[p] = v; }
    return out;
  };
  const estimativas: Partial<Record<Ano, Estimativa>> = {};
  if (r.estimativas && typeof r.estimativas === "object") {
    for (const ano of ANOS) {
      const e = (r.estimativas as Record<string, unknown>)[ano] as Record<string, unknown> | undefined;
      if (!e || typeof e !== "object") continue;
      const x: Estimativa = { cbs: pct(e.cbs, 50) ?? null, ibs: pct(e.ibs, 50) ?? null, redutor: pct(e.redutor) ?? null };
      if (x.cbs !== null || x.ibs !== null || x.redutor !== null) estimativas[ano] = x;
    }
  }
  const perfilInsumo: Record<string, Perfil> = {};
  if (r.perfilInsumo && typeof r.perfilInsumo === "object") {
    for (const [k, v] of Object.entries(r.perfilInsumo as Record<string, unknown>)) if (typeof v === "string" && perfis.includes(v as Perfil) && k.length < 100) perfilInsumo[k] = v as Perfil;
  }
  return {
    modoPreco: r.modoPreco === "SEM_IVA" ? "SEM_IVA" : "INCLUI_IVA",
    obraPublica: r.obraPublica === true,
    estimativas,
    aproveitamento: porPerfil(r.aproveitamento),
    icmsIss: porPerfil(r.icmsIss),
    perfilInsumo,
  };
}
