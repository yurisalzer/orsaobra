/**
 * Organização padrão (Prefeitura Municipal de Macaé), criada pela migração
 * 20261210020000_organizacoes com este identificador fixo.
 *
 * Desde a etapa 2 do multiorganização, cada registro é gravado com a
 * organização ativa do usuário (o banco não tem mais valor padrão). Até a
 * etapa 3 (cadastro com CNPJ), os usuários novos entram nesta organização.
 */
export const ORGANIZACAO_PADRAO_ID = "a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60";
export const ORGANIZACAO_PADRAO_NOME = "Prefeitura Municipal de Macaé";

/** Inclui o usuário na organização padrão (sem efeito se já for membro). */
export const comandoMembroPadrao = (usuarioId: string) => ({
  sql: `INSERT INTO organizacao_membro (organizacao_id, usuario_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
  params: [ORGANIZACAO_PADRAO_ID, usuarioId],
});
