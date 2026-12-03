-- Fonte SIURB-SP (Secretaria de Infraestrutura Urbana e Obras — Prefeitura de São Paulo).
INSERT INTO fonte (codigo, nome, oficial)
VALUES ('SIURB', 'SIURB-SP — Tabelas de custos da Secretaria de Infraestrutura Urbana e Obras (Prefeitura de São Paulo)', true)
ON CONFLICT (codigo) DO NOTHING;
