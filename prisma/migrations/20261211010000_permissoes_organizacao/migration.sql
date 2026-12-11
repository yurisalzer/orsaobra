-- Multiorganização — etapa 4 (gestores e permissões). Ver docs/PLANEJAMENTO_MAPA.md, seção 3.
--
-- As permissões de trabalho passam a valer por organização: cada membro tem
-- as suas em cada organização de que participa (organizacao_permissao).
-- Em usuario_permissao fica só "Usuários e permissões" (USUARIOS), que marca
-- o administrador geral do sistema: ele tem todas as permissões em todas as
-- organizações (inclusive a importação de bases, que já seguia USUARIOS).
--
-- Migração dos dados: cada membro recebe, em cada organização de que já
-- participa, as mesmas permissões que tinha no sistema. Ninguém ganha nem
-- perde acesso.

CREATE TABLE organizacao_permissao (
  organizacao_id uuid NOT NULL,
  usuario_id     uuid NOT NULL,
  permissao      text NOT NULL,
  concedida_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organizacao_id, usuario_id, permissao),
  CONSTRAINT organizacao_permissao_membro_fkey FOREIGN KEY (organizacao_id, usuario_id)
    REFERENCES organizacao_membro (organizacao_id, usuario_id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT organizacao_permissao_valida CHECK (permissao IN
    ('CONSULTA', 'ORCAMENTOS_VER', 'ORCAMENTOS_EDITAR', 'RELATORIOS', 'COMPOSICOES', 'BDI', 'CABECALHOS', 'MEDICOES_VER', 'MEDICOES_EDITAR'))
);
CREATE INDEX organizacao_permissao_usuario_idx ON organizacao_permissao (usuario_id);

INSERT INTO organizacao_permissao (organizacao_id, usuario_id, permissao)
SELECT m.organizacao_id, m.usuario_id, p.permissao
  FROM organizacao_membro m JOIN usuario_permissao p ON p.usuario_id = m.usuario_id
 WHERE p.permissao IN ('CONSULTA', 'ORCAMENTOS_VER', 'ORCAMENTOS_EDITAR', 'RELATORIOS', 'COMPOSICOES', 'BDI', 'CABECALHOS', 'MEDICOES_VER', 'MEDICOES_EDITAR');

DELETE FROM usuario_permissao WHERE permissao <> 'USUARIOS';
ALTER TABLE usuario_permissao DROP CONSTRAINT usuario_permissao_valida;
ALTER TABLE usuario_permissao ADD CONSTRAINT usuario_permissao_valida CHECK (permissao = 'USUARIOS');
