# Reforma tributária — IBS, CBS e créditos por composição

**Em teste:** página `/teste/reforma-tributaria` (menu Administrador → "Teste:
reforma tributária"), visível só para o administrador geral; os demais
recebem "página não encontrada". Depois da conferência, o painel
(`PainelIva`) pode ir para a tela pública do item.

Painel que, para uma composição,
abre a analítica até os insumos (inclusive auxiliares) e mostra, de 2026 a
2033, o CBS, o IBS, o IVA (CBS + IBS) embutidos em cada insumo e o crédito que
geram. Ao clicar num insumo, o painel ao lado mostra os valores dele. É uma
**simulação**, não apuração fiscal.

Código: `src/lib/tributos/` (parâmetros, perfis, cálculo e abertura da
composição) e `src/app/(app)/teste/reforma-tributaria/` (página e `PainelIva.tsx`).

## Parâmetros oficiais (`parametros.ts`)

Só entram valores publicados; o restante fica **a definir** e o usuário pode
informar estimativas, que aparecem marcadas como "estimativa".

| Ano | CBS | IBS | ICMS/ISS restante | Redutor compras públicas |
|---|---|---|---|---|
| 2026 | 0,9% (LC 214, art. 346) | 0,1% (art. 343) | 100% | — |
| 2027 | 10,4% = referência 10,5% (Res. SF 61/2026) − 0,1 p.p. (art. 347) | 0,1% (art. 344) | 100% | 39,7% (Res. SF 61/2026, art. 2º) |
| 2028 | a definir (Senado, art. 349) | 0,1% (art. 344) | 100% | a definir |
| 2029–2032 | a definir | a definir (arts. 361–364: 10/20/30/40% da receita de ICMS/ISS) | 90/80/70/60% (ADCT, art. 128) | a definir |
| 2033 | a definir | a definir (art. 365) | 0% (ADCT, art. 129) | a definir |

- 2026 é ano de teste: o valor é compensado com PIS/Cofins e fica dispensado
  para quem cumpre as obrigações acessórias (art. 348).
- Serviço de construção civil: alíquotas reduzidas em **50%** (arts. 252, V, e 261).
- Obra para a administração pública: redutor do art. 472; sem o limite de
  crédito de materiais do art. 255, § 5º (§ 6º).

Ao fixar novas alíquotas (o Senado fixa até 31/10 do ano anterior), atualize
`TRANSICAO` com o fundamento e ajuste os testes em `tests/tributos/`.

## Perfis de crédito (`perfis.ts`)

Classificação automática pela classe publicada pela fonte (SINAPI, SICRO,
SICOR, DER-ES, SIURB…) ou pelo prefixo do código (SCO: MAT, MOD/MOI, EVE).
O usuário pode reclassificar cada insumo.

| Perfil | Aproveitamento padrão | Fundamento |
|---|---|---|
| Material | 100% | art. 47 |
| Equipamento (aquisição) | 100% | art. 108 |
| Equipamento (locação), serviço contratado | 100% | art. 47 |
| Mão de obra própria e encargos | 0% | art. 6º, I, a |
| Equipamento (custo horário), encargo complementar, eventual, composição sem analítica, não classificado | **informar** (crédito zero até lá) | — |

A EMOP não publica a classe dos elementares: só a mão de obra é reconhecida
pela descrição; os demais ficam "não classificados" até o usuário classificar.

## Cálculo (`calculo.ts`)

Para cada insumo, com V = coeficiente × preço (× (1 + percentual)):

- ICMS/ISS restante = V × carga informada pelo usuário × % restante do ano
- base = V − ICMS/ISS restante; se o preço já inclui o IBS/CBS (padrão), base ÷ (1 + CBS + IBS)
- CBS = base × CBS; IBS = base × IBS; IVA = CBS + IBS
- crédito = IVA × aproveitamento do perfil

Na composição, também o IBS/CBS sobre a prestação do serviço:
preço (sem BDI) × (CBS + IBS) × 50% × (1 − redutor, se obra pública), e o
saldo (devido − crédito).

As premissas (modo do preço, obra pública, estimativas, aproveitamentos,
ICMS/ISS embutido, reclassificações) ficam salvas no navegador do usuário.
Sem ICMS/ISS informado, a carga é considerada zero e o crédito pode estar
superestimado — a tela avisa.

## Referências

- LC 214/2025 (texto integral): https://legis.senado.leg.br/norma/40180341/publicacao/40181429
- Resolução SF nº 61/2026 (PRS 76/2026), parecer da CAE de 09/12/2026.
- Método de referência estudado (não copiado): https://obrasinteligentes.ia.br/credito-iva-sinapi/
