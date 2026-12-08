-- URBEL é catálogo próprio (independente da SUDECAP): passa a ser exibida como URBEL-BH.
UPDATE fonte SET nome = 'URBEL-BH — Tabelas de preços da URBEL (Companhia Urbanizadora e de Habitação de Belo Horizonte)'
WHERE codigo = 'URBEL';
