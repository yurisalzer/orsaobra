import Decimal from "decimal.js";
import type { AnaliticaSicro } from "@/lib/importacao/adaptadores/sicro-xlsx";

/**
 * Valor numérico da composição SICRO como texto decimal comum. O DNIT publica
 * quantidades pequenas em notação científica ("2E-05") e usa "-" onde o valor
 * não se aplica (ex.: custo do FIC): notação científica vira decimal sem perda;
 * o que não é número vira null (não publicado) — nunca é transformado em zero.
 */
export function numeroPublicado(v: string | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(s)) return null;
  return new Decimal(s).toFixed();
}

const NUMERICOS: Record<string, string[]> = {
  equipamentos: ["quantidade", "operativa", "improdutiva", "custoProdutivo", "custoImprodutivo", "custoHorario"],
  maoDeObra: ["quantidade", "custoHorario", "custo"],
  materiais: ["quantidade", "precoUnitario", "custo"],
  auxiliares: ["quantidade", "custoUnitario", "custo"],
  tempoFixo: ["quantidade", "custoUnitario", "custo"],
  transporte: ["quantidade", "custo"],
};

/** Composição SICRO (SICRO, SICOR-MG, DER-ES) pronta para exibir e para os relatórios. */
export function normalizarAnaliticaSicro(a: AnaliticaSicro): AnaliticaSicro {
  const secao = <T extends object>(nome: string, linhas: T[] | undefined): T[] =>
    (linhas ?? []).map((l) => ({ ...l, ...Object.fromEntries(NUMERICOS[nome].map((k) => [k, numeroPublicado((l as Record<string, string | null>)[k])])) }));
  return {
    ...a,
    fic: numeroPublicado(a.fic),
    producao: { quantidade: numeroPublicado(a.producao?.quantidade), unidade: a.producao?.unidade ?? null },
    equipamentos: secao("equipamentos", a.equipamentos),
    maoDeObra: secao("maoDeObra", a.maoDeObra),
    materiais: secao("materiais", a.materiais),
    auxiliares: secao("auxiliares", a.auxiliares),
    tempoFixo: secao("tempoFixo", a.tempoFixo),
    transporte: secao("transporte", a.transporte),
    totais: Object.fromEntries(Object.entries(a.totais ?? {}).map(([k, v]) => [k, numeroPublicado(v)])),
    observacoes: a.observacoes ?? [],
  };
}
