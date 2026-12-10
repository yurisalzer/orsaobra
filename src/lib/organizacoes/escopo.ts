/**
 * Isolamento entre organizações (etapa 2 do multiorganização).
 *
 * Cada registro "dono" pertence a uma organização: obra (e, por ela,
 * orçamentos, revisões, contratos e medições), empresa, BDI, cabeçalho e item
 * próprio (insumo/composição). O servidor só lê e grava registros da
 * organização ativa do usuário; referências a registros de outra organização
 * são recusadas como "não encontrado".
 */
import type { Executor } from "@/lib/banco/executor";

export type EntidadeOrganizacao = "obra" | "orcamento" | "revisao" | "contrato" | "medicao" | "empresa" | "bdi" | "cabecalho" | "item_proprio";

const SQL_DONO: Record<EntidadeOrganizacao, string> = {
  obra: `SELECT organizacao_id AS org FROM obra WHERE id = $1`,
  orcamento: `SELECT o.organizacao_id AS org FROM orcamento x JOIN obra o ON o.id = x.obra_id WHERE x.id = $1`,
  revisao: `SELECT o.organizacao_id AS org FROM orcamento_revisao r JOIN orcamento x ON x.id = r.orcamento_id JOIN obra o ON o.id = x.obra_id WHERE r.id = $1`,
  contrato: `SELECT o.organizacao_id AS org FROM contrato c JOIN obra o ON o.id = c.obra_id WHERE c.id = $1`,
  medicao: `SELECT o.organizacao_id AS org FROM medicao m JOIN contrato c ON c.id = m.contrato_id JOIN obra o ON o.id = c.obra_id WHERE m.id = $1`,
  empresa: `SELECT organizacao_id AS org FROM empresa WHERE id = $1`,
  bdi: `SELECT organizacao_id AS org FROM bdi_perfil WHERE id = $1`,
  cabecalho: `SELECT organizacao_id AS org FROM cabecalho_relatorio WHERE id = $1`,
  item_proprio: `SELECT organizacao_id AS org FROM item_proprio WHERE item_id = $1`,
};

const NAO_ENCONTRADO: Record<EntidadeOrganizacao, string> = {
  obra: "Obra não encontrada.",
  orcamento: "Orçamento não encontrado.",
  revisao: "Revisão não encontrada.",
  contrato: "Contrato não encontrado.",
  medicao: "Medição não encontrada.",
  empresa: "Empresa não encontrada.",
  bdi: "Perfil de BDI não encontrado.",
  cabecalho: "Cabeçalho não encontrado.",
  item_proprio: "Item não encontrado.",
};

/** Organização dona do registro (null se não existir). */
export async function organizacaoDe(ex: Executor, entidade: EntidadeOrganizacao, id: string): Promise<string | null> {
  const [r] = await ex.consulta<{ org: string }>(SQL_DONO[entidade], [id]);
  return r?.org ?? null;
}

/** O registro existe e é da organização informada? */
export async function daOrganizacao(ex: Executor, entidade: EntidadeOrganizacao, id: string, organizacaoId: string | null): Promise<boolean> {
  if (!organizacaoId) return false;
  return (await organizacaoDe(ex, entidade, id)) === organizacaoId;
}

/**
 * Exige que o registro seja da organização; senão lança `Erro` com a mensagem
 * de "não encontrado" (não revela que existe em outra organização).
 */
export async function exigirDaOrganizacao(
  ex: Executor, entidade: EntidadeOrganizacao, id: string, organizacaoId: string | null, Erro: new (mensagem: string) => Error,
): Promise<void> {
  if (!(await daOrganizacao(ex, entidade, id, organizacaoId))) throw new Erro(NAO_ENCONTRADO[entidade]);
}

/**
 * Itens de referência que a organização pode usar: os oficiais (de qualquer
 * fonte) e os próprios dela. Devolve os ids recusados (próprios de outra organização).
 */
export async function itensDeOutraOrganizacao(ex: Executor, itemIds: string[], organizacaoId: string | null): Promise<string[]> {
  if (!itemIds.length) return [];
  const r = await ex.consulta<{ id: string }>(
    `SELECT p.item_id AS id FROM item_proprio p WHERE p.item_id = ANY($1::uuid[]) AND p.organizacao_id IS DISTINCT FROM $2::uuid`,
    [itemIds, organizacaoId],
  );
  return r.map((x) => x.id);
}

/** Exige que todos os itens possam ser usados pela organização. */
export async function exigirItensUsaveis(ex: Executor, itemIds: string[], organizacaoId: string | null, Erro: new (mensagem: string) => Error): Promise<void> {
  if ((await itensDeOutraOrganizacao(ex, itemIds, organizacaoId)).length) throw new Erro(NAO_ENCONTRADO.item_proprio);
}

/** Condição SQL: o item `alias` (item_referencia) é oficial ou próprio da organização no parâmetro `$n`. */
export const sqlItemVisivel = (alias: string, param: string) =>
  `NOT EXISTS (SELECT 1 FROM item_proprio pv WHERE pv.item_id = ${alias}.id AND pv.organizacao_id IS DISTINCT FROM ${param}::uuid)`;
