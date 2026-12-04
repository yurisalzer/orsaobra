-- Fonte DER-ES (Departamento de Edificações e de Rodovias do Espírito Santo).
INSERT INTO fonte (codigo, nome, oficial)
VALUES ('DER-ES', 'DER-ES — Tabela referencial de obras do Departamento de Edificações e de Rodovias do Espírito Santo', true)
ON CONFLICT (codigo) DO NOTHING;
