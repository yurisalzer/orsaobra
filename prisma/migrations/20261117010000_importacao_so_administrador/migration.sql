-- Importação de bases passa a ser exclusiva do administrador (quem tem "USUARIOS").
DELETE FROM usuario_permissao p
 WHERE p.permissao = 'IMPORTACAO'
   AND NOT EXISTS (SELECT 1 FROM usuario_permissao a WHERE a.usuario_id = p.usuario_id AND a.permissao = 'USUARIOS');

INSERT INTO usuario_permissao (usuario_id, permissao)
SELECT a.usuario_id, 'IMPORTACAO' FROM usuario_permissao a WHERE a.permissao = 'USUARIOS'
ON CONFLICT DO NOTHING;
