-- Multiorganização — etapa 1 (fundação). Ver docs/PLANEJAMENTO_MAPA.md, seção 3.
--
-- Cria as organizações e os membros, e dá dono (organizacao_id) aos registros
-- que pertencem a uma organização. Os dados atuais passam a ser da
-- Prefeitura Municipal de Macaé (identificador fixo abaixo).
--
-- TRANSITÓRIO (etapa 1): organizacao_id tem DEFAULT = Macaé, para que o
-- sistema continue funcionando exatamente como antes enquanto houver uma só
-- organização. A etapa 2 retira o DEFAULT e passa a gravar a organização ativa.

CREATE TABLE organizacao (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome          text NOT NULL,
  cnpj          text,                      -- somente dígitos; em branco até ser informado
  ativa         boolean NOT NULL DEFAULT true,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organizacao_nome_check CHECK (length(btrim(nome)) >= 2),
  CONSTRAINT organizacao_cnpj_check CHECK (cnpj IS NULL OR cnpj ~ '^[0-9]{14}$')
);
CREATE UNIQUE INDEX organizacao_cnpj_key ON organizacao (cnpj);

CREATE TABLE organizacao_membro (
  organizacao_id uuid NOT NULL REFERENCES organizacao(id) ON DELETE CASCADE ON UPDATE CASCADE,
  usuario_id     uuid NOT NULL REFERENCES usuario(id) ON DELETE CASCADE ON UPDATE CASCADE,
  gestor         boolean NOT NULL DEFAULT false,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organizacao_id, usuario_id)
);
CREATE INDEX organizacao_membro_usuario_idx ON organizacao_membro (usuario_id);

INSERT INTO organizacao (id, nome)
VALUES ('a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60', 'Prefeitura Municipal de Macaé');

-- Todos os usuários atuais entram em Macaé; os administradores são os gestores iniciais.
INSERT INTO organizacao_membro (organizacao_id, usuario_id, gestor)
SELECT 'a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60', u.id,
       EXISTS (SELECT 1 FROM usuario_permissao p WHERE p.usuario_id = u.id AND p.permissao = 'USUARIOS')
  FROM usuario u;

-- Dono dos registros (preenche os existentes com Macaé pelo DEFAULT).
ALTER TABLE obra                ADD COLUMN organizacao_id uuid NOT NULL DEFAULT 'a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60' REFERENCES organizacao(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE empresa             ADD COLUMN organizacao_id uuid NOT NULL DEFAULT 'a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60' REFERENCES organizacao(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE item_proprio        ADD COLUMN organizacao_id uuid NOT NULL DEFAULT 'a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60' REFERENCES organizacao(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE bdi_perfil          ADD COLUMN organizacao_id uuid NOT NULL DEFAULT 'a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60' REFERENCES organizacao(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE cabecalho_relatorio ADD COLUMN organizacao_id uuid NOT NULL DEFAULT 'a1c0e5b2-6d4f-4c8e-9b3a-2f7d8e1c4a60' REFERENCES organizacao(id) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX obra_organizacao_idx                ON obra (organizacao_id);
CREATE INDEX empresa_organizacao_idx             ON empresa (organizacao_id);
CREATE INDEX item_proprio_organizacao_idx        ON item_proprio (organizacao_id);
CREATE INDEX bdi_perfil_organizacao_idx          ON bdi_perfil (organizacao_id);
CREATE INDEX cabecalho_relatorio_organizacao_idx ON cabecalho_relatorio (organizacao_id);

-- Unicidade passa a valer por organização (mantém os nomes das restrições,
-- usados nas mensagens de erro do sistema).
DROP INDEX empresa_cnpj_key;
CREATE UNIQUE INDEX empresa_cnpj_key ON empresa (organizacao_id, cnpj);
DROP INDEX bdi_perfil_nome_key;
CREATE UNIQUE INDEX bdi_perfil_nome_key ON bdi_perfil (organizacao_id, nome);
