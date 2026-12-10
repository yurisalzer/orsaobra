-- Multiorganização — etapa 3 (cadastro com CNPJ). Ver docs/PLANEJAMENTO_MAPA.md, seção 3.
--
-- 1. Tipo da organização: ORGANIZACAO (prefeitura, órgão, empresa) ou
--    INDIVIDUAL (espaço de um usuário que se cadastrou sem CNPJ e usa o
--    sistema sozinho). As existentes são do tipo ORGANIZACAO.
-- 2. Solicitações feitas no cadastro com CNPJ:
--    NOVA   = CNPJ ainda sem organização; o administrador libera e a
--             organização é criada, com o solicitante como primeiro gestor;
--    ACESSO = CNPJ de uma organização existente; o gestor dela aprova.

ALTER TABLE organizacao ADD COLUMN tipo text NOT NULL DEFAULT 'ORGANIZACAO';
ALTER TABLE organizacao ADD CONSTRAINT organizacao_tipo_check CHECK (tipo IN ('ORGANIZACAO', 'INDIVIDUAL'));
ALTER TABLE organizacao ADD CONSTRAINT organizacao_individual_sem_cnpj CHECK (tipo = 'ORGANIZACAO' OR cnpj IS NULL);

CREATE TABLE solicitacao_organizacao (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id     uuid NOT NULL REFERENCES usuario(id) ON DELETE CASCADE ON UPDATE CASCADE,
  tipo           text NOT NULL,
  cnpj           text NOT NULL,
  nome           text NOT NULL,            -- nome da organização informado no cadastro
  organizacao_id uuid REFERENCES organizacao(id) ON DELETE CASCADE ON UPDATE CASCADE,
  situacao       text NOT NULL DEFAULT 'PENDENTE',
  criado_em      timestamptz NOT NULL DEFAULT now(),
  decidido_em    timestamptz,
  decidido_por   uuid REFERENCES usuario(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT solicitacao_organizacao_tipo_check CHECK (tipo IN ('NOVA', 'ACESSO')),
  CONSTRAINT solicitacao_organizacao_situacao_check CHECK (situacao IN ('PENDENTE', 'APROVADA', 'RECUSADA')),
  CONSTRAINT solicitacao_organizacao_cnpj_check CHECK (cnpj ~ '^[0-9]{14}$'),
  CONSTRAINT solicitacao_organizacao_nome_check CHECK (length(btrim(nome)) >= 2),
  -- pedido de acesso aponta a organização; o de organização nova passa a apontar quando aprovado
  CONSTRAINT solicitacao_organizacao_alvo_check CHECK (tipo = 'NOVA' AND situacao <> 'APROVADA' OR organizacao_id IS NOT NULL)
);
-- no máximo uma solicitação pendente por usuário
CREATE UNIQUE INDEX solicitacao_organizacao_pendente_key ON solicitacao_organizacao (usuario_id) WHERE situacao = 'PENDENTE';
CREATE INDEX solicitacao_organizacao_org_idx ON solicitacao_organizacao (organizacao_id) WHERE situacao = 'PENDENTE';
CREATE INDEX solicitacao_organizacao_cnpj_idx ON solicitacao_organizacao (cnpj) WHERE situacao = 'PENDENTE';
