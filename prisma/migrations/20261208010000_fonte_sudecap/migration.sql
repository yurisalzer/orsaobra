-- Fonte SUDECAP-BH (SUDECAP/SMOBI, Prefeitura de Belo Horizonte), independente da URBEL-BH.
INSERT INTO fonte (codigo, nome, oficial)
VALUES ('SUDECAP', 'SUDECAP-BH — Tabelas de preços da SUDECAP (Secretaria Municipal de Obras e Infraestrutura de Belo Horizonte)', true)
ON CONFLICT (codigo) DO NOTHING;
