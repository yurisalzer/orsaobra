-- Fonte URBEL/SUDECAP (Prefeitura de Belo Horizonte).
INSERT INTO fonte (codigo, nome, oficial)
VALUES ('URBEL', 'URBEL/SUDECAP — Tabelas de preços da Prefeitura de Belo Horizonte', true)
ON CONFLICT (codigo) DO NOTHING;
