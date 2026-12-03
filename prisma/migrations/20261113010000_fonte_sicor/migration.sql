-- Fonte SICOR-MG (DER-MG / SEINFRA-MG).
INSERT INTO fonte (codigo, nome, oficial)
VALUES ('SICOR', 'SICOR-MG — Sistema de Custos Referenciais de Obras (DER-MG / SEINFRA-MG)', true)
ON CONFLICT (codigo) DO NOTHING;
