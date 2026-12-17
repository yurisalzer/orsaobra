/**
 * Parâmetros da transição do IBS e da CBS (2026–2033), com o fundamento de
 * cada valor. Só entram números publicados em norma; o que ainda depende de
 * resolução do Senado fica nulo ("a definir") e pode ser preenchido pelo
 * usuário como estimativa própria, sempre identificada como tal.
 *
 * Fontes conferidas:
 *  - LC 214/2025, texto integral (legis.senado.leg.br/norma/40180341):
 *    arts. 343, 344, 346, 347, 348, 349, 361–365, 472 e 473.
 *  - EC 132/2023, ADCT arts. 128 e 129 (redução do ICMS/ISS de 2029 a 2032 e
 *    extinção em 2033).
 *  - Resolução do Senado Federal nº 61/2026 (PRS 76/2026): CBS de referência de
 *    10,5% e redutor de 39,7% nas compras públicas, ambos para 2027 (texto do
 *    projeto no parecer da CAE de 09/12/2026).
 */

export const ANOS = [2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033] as const;
export type Ano = (typeof ANOS)[number];

export type Situacao = "LEI" | "RESOLUCAO" | "A_DEFINIR";

export interface ValorOficial {
  /** em %, ou null quando ainda não fixado */
  valor: number | null;
  situacao: Situacao;
  fundamento: string;
}

export interface ParametrosAno {
  ano: Ano;
  cbs: ValorOficial;
  ibs: ValorOficial;
  /** Parcela do ICMS/ISS que ainda existe no ano (% das alíquotas de 2026). */
  remanescenteIcmsIss: ValorOficial;
  /** Redutor das alíquotas nas compras da administração pública (art. 472). */
  redutorComprasPublicas: ValorOficial;
  observacao?: string;
}

const lei = (valor: number, fundamento: string): ValorOficial => ({ valor, situacao: "LEI", fundamento });
const resolucao = (valor: number, fundamento: string): ValorOficial => ({ valor, situacao: "RESOLUCAO", fundamento });
const aDefinir = (fundamento: string): ValorOficial => ({ valor: null, situacao: "A_DEFINIR", fundamento });

const CBS_SENADO = "Alíquota de referência fixada por resolução do Senado até 31/10 do ano anterior (LC 214/2025, art. 349, I)";
const IBS_SENADO = "Alíquota de referência estadual e municipal fixada por resolução do Senado (LC 214/2025, art. 349, II, e arts. 361 a 365)";
const REDUTOR_SENADO = "Redutor fixado por resolução do Senado (LC 214/2025, arts. 349, III, e 472)";
const ADCT = (pct: number) => `EC 132/2023 — ADCT, art. 128: alíquotas do ICMS e do ISS reduzidas a ${pct}% em relação às de 2026`;

export const TRANSICAO: readonly ParametrosAno[] = [
  {
    ano: 2026,
    cbs: lei(0.9, "LC 214/2025, art. 346"),
    ibs: lei(0.1, "LC 214/2025, art. 343 (alíquota estadual)"),
    remanescenteIcmsIss: lei(100, "ICMS e ISS integrais (EC 132/2023)"),
    redutorComprasPublicas: lei(0, "Sem redutor em 2026 (art. 472 vale de 2027 a 2033)"),
    observacao: "Ano de teste: o valor recolhido é compensado com PIS/Cofins e fica dispensado para quem cumpre as obrigações acessórias (LC 214/2025, art. 348).",
  },
  {
    ano: 2027,
    cbs: resolucao(10.4, "Referência de 10,5% (Resolução SF nº 61/2026) reduzida em 0,1 ponto (LC 214/2025, art. 347)"),
    ibs: lei(0.1, "LC 214/2025, art. 344: 0,05% estadual + 0,05% municipal"),
    remanescenteIcmsIss: lei(100, "ICMS e ISS integrais até 2028 (EC 132/2023)"),
    redutorComprasPublicas: resolucao(39.7, "Resolução SF nº 61/2026, art. 2º (LC 214/2025, art. 472)"),
    observacao: "PIS/Cofins extintos a partir de 2027 (EC 132/2023).",
  },
  {
    ano: 2028,
    cbs: aDefinir(`${CBS_SENADO}; na cobrança, menos 0,1 ponto (art. 347)`),
    ibs: lei(0.1, "LC 214/2025, art. 344: 0,05% estadual + 0,05% municipal"),
    remanescenteIcmsIss: lei(100, "ICMS e ISS integrais até 2028 (EC 132/2023)"),
    redutorComprasPublicas: aDefinir(REDUTOR_SENADO),
  },
  { ano: 2029, cbs: aDefinir(CBS_SENADO), ibs: aDefinir(`${IBS_SENADO}; calibrada para repor 10% da receita de ICMS/ISS (art. 361)`), remanescenteIcmsIss: lei(90, ADCT(90)), redutorComprasPublicas: aDefinir(REDUTOR_SENADO) },
  { ano: 2030, cbs: aDefinir(CBS_SENADO), ibs: aDefinir(`${IBS_SENADO}; calibrada para repor 20% da receita de ICMS/ISS (art. 362)`), remanescenteIcmsIss: lei(80, ADCT(80)), redutorComprasPublicas: aDefinir(REDUTOR_SENADO) },
  { ano: 2031, cbs: aDefinir(CBS_SENADO), ibs: aDefinir(`${IBS_SENADO}; calibrada para repor 30% da receita de ICMS/ISS (art. 363)`), remanescenteIcmsIss: lei(70, ADCT(70)), redutorComprasPublicas: aDefinir(REDUTOR_SENADO) },
  { ano: 2032, cbs: aDefinir(CBS_SENADO), ibs: aDefinir(`${IBS_SENADO}; calibrada para repor 40% da receita de ICMS/ISS (art. 364)`), remanescenteIcmsIss: lei(60, ADCT(60)), redutorComprasPublicas: aDefinir(REDUTOR_SENADO) },
  { ano: 2033, cbs: aDefinir(CBS_SENADO), ibs: aDefinir(`${IBS_SENADO}; alíquota plena (art. 365)`), remanescenteIcmsIss: lei(0, "EC 132/2023 — ADCT, art. 129: ICMS e ISS extintos em 2033"), redutorComprasPublicas: aDefinir(REDUTOR_SENADO) },
];

/** Redução das alíquotas nos serviços de construção civil (LC 214/2025, arts. 252, V, e 261). */
export const REDUCAO_CONSTRUCAO_CIVIL = { valor: 50, fundamento: "LC 214/2025, art. 261 (operações com bens imóveis, inclusive serviços de construção civil — art. 252, V)" } as const;

export const ROTULO_SITUACAO: Record<Situacao, string> = { LEI: "lei", RESOLUCAO: "resolução do Senado", A_DEFINIR: "a definir" };
