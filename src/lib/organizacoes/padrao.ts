/**
 * Organização padrão (Prefeitura Municipal de Macaé), criada pela migração
 * 20261210020000_organizacoes com este identificador fixo.
 *
 * Desde a etapa 2 do multiorganização, cada registro é gravado com a
 * organização ativa do usuário (o banco não tem valor padrão). Desde a etapa
 * 3, os usuários novos entram na organização do pedido feito no cadastro
 * (src/lib/organizacoes/solicitacoes.ts) ou na organização ativa de quem os
 * cria. O identificador fixo é usado pelos testes e pela migração.
 */
export const ORGANIZACAO_PADRAO_ID = "a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60";
export const ORGANIZACAO_PADRAO_NOME = "Prefeitura Municipal de Macaé";
