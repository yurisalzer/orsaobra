/**
 * Perfis de crédito dos insumos. O perfil define o percentual de aproveitamento
 * do crédito de IBS/CBS sobre a aquisição. Só há percentual padrão quando a
 * lei o determina; nos demais casos o perfil fica "pendente" (sem crédito até
 * o usuário informar a premissa).
 */
import { normalizar } from "./texto";

export type Perfil =
  | "MATERIAL"
  | "EQUIPAMENTO_AQUISICAO"
  | "EQUIPAMENTO_LOCACAO"
  | "EQUIPAMENTO_HORARIO"
  | "SERVICO"
  | "MAO_DE_OBRA"
  | "ENCARGO_COMPLEMENTAR"
  | "EVENTUAL"
  | "COMPOSICAO_SEM_ANALITICA"
  | "NAO_CLASSIFICADO";

export interface DefinicaoPerfil {
  rotulo: string;
  /** % de aproveitamento padrão; null = premissa pendente (crédito zero até ser informada) */
  aproveitamento: number | null;
  fundamento: string;
}

export const PERFIS: Record<Perfil, DefinicaoPerfil> = {
  MATERIAL: { rotulo: "Material", aproveitamento: 100, fundamento: "Crédito de toda aquisição com IBS/CBS pago, exceto uso e consumo pessoal (LC 214/2025, art. 47)" },
  EQUIPAMENTO_AQUISICAO: { rotulo: "Equipamento (aquisição)", aproveitamento: 100, fundamento: "Bem de capital: crédito integral e imediato (LC 214/2025, art. 108)" },
  EQUIPAMENTO_LOCACAO: { rotulo: "Equipamento (locação)", aproveitamento: 100, fundamento: "Serviço/locação adquirido de contribuinte (LC 214/2025, art. 47)" },
  EQUIPAMENTO_HORARIO: { rotulo: "Equipamento (custo horário)", aproveitamento: null, fundamento: "O custo horário mistura depreciação, juros, manutenção e combustível: informe a parcela creditável" },
  SERVICO: { rotulo: "Serviço contratado", aproveitamento: 100, fundamento: "Serviço adquirido de contribuinte (LC 214/2025, art. 47)" },
  MAO_DE_OBRA: { rotulo: "Mão de obra própria e encargos", aproveitamento: 0, fundamento: "Não há incidência sobre a relação de emprego, logo não há crédito (LC 214/2025, art. 6º, I, a)" },
  ENCARGO_COMPLEMENTAR: { rotulo: "Encargo complementar (alimentação, transporte, EPI, exames, seguro)", aproveitamento: null, fundamento: "Depende da forma de fornecimento; EPI, uniforme e alimentação no local de trabalho não são uso pessoal (LC 214/2025, art. 57, § 3º)" },
  EVENTUAL: { rotulo: "Eventual / percentual", aproveitamento: null, fundamento: "Parcela percentual da fonte: informe a premissa" },
  COMPOSICAO_SEM_ANALITICA: { rotulo: "Composição sem analítica publicada", aproveitamento: null, fundamento: "Não é possível abrir em insumos: informe a parcela creditável" },
  NAO_CLASSIFICADO: { rotulo: "Não classificado", aproveitamento: null, fundamento: "A fonte não informa a classe do insumo: classifique-o" },
};

export const ORDEM_PERFIS = Object.keys(PERFIS) as Perfil[];

export interface InsumoParaClassificar {
  fonte: string;
  codigo: string;
  descricao: string | null;
  grupo: string | null;
  tipo: "INSUMO" | "COMPOSICAO";
}

/** Classifica pelo que a fonte publica (classe/grupo/seção ou prefixo do código). */
export function classificar(i: InsumoParaClassificar): { perfil: Perfil; motivo: string } {
  const g = normalizar(i.grupo);
  const d = normalizar(i.descricao);
  const por = (perfil: Perfil, motivo: string) => ({ perfil, motivo });
  if (i.tipo === "COMPOSICAO") return por("COMPOSICAO_SEM_ANALITICA", "composição sem analítica na base selecionada");

  // SCO-Rio: prefixo do código publicado
  if (i.fonte === "SCO") {
    if (/^MO[DI]/.test(i.codigo)) return por("MAO_DE_OBRA", `código ${i.codigo.slice(0, 3)} (mão de obra)`);
    if (/^MAT/.test(i.codigo)) return por("MATERIAL", "código MAT (materiais)");
    if (/^EVE/.test(i.codigo)) return por("EVENTUAL", "código EVE (eventuais)");
    if (/^(EQ|REQ)/.test(i.codigo)) return por("EQUIPAMENTO_HORARIO", "seção de instrumentos e equipamentos");
  }

  if (/REUTILIZA/.test(g)) return por(/EQUIPAMENTO/.test(g) ? "EQUIPAMENTO_HORARIO" : "COMPOSICAO_SEM_ANALITICA", `classe "${i.grupo}" (serviço/equipamento reutilizado)`);
  if (/ENCARGOS COMPLEMENTARES/.test(g))return por("ENCARGO_COMPLEMENTAR", `classe "${i.grupo}"`);
  if (/MAO.DE.OBRA/.test(g) || /^MAO.DE.OBRA/.test(d)) return por("MAO_DE_OBRA", i.grupo ? `classe "${i.grupo}"` : "descrição de mão de obra");
  if (/EQUIPAMENTO/.test(g) && /LOCACAO/.test(g)) return por("EQUIPAMENTO_LOCACAO", `classe "${i.grupo}"`);
  if (/EQUIPAMENTO/.test(g) && /AQUISICAO/.test(g)) return por("EQUIPAMENTO_AQUISICAO", `classe "${i.grupo}"`);
  if (/EQUIPAMENTO/.test(g)) return por("EQUIPAMENTO_HORARIO", `classe "${i.grupo}"`);
  if (/^SERVICOS?$/.test(g)) return por("SERVICO", `classe "${i.grupo}"`);
  if (/MATERIA/.test(g)) return por("MATERIAL", `classe "${i.grupo}"`);
  if (/EVENTUA/.test(g)) return por("EVENTUAL", `classe "${i.grupo}"`);
  return por("NAO_CLASSIFICADO", i.grupo ? `classe "${i.grupo}" sem correspondência` : "a fonte não publica a classe do insumo");
}
