# Planejamento — Multiorganização e Mapa de Obras

Versão 1 — 09/12/2026

Este documento registra as decisões tomadas para dois módulos novos: o
sistema multiorganização e o mapa de obras. **Ainda não há código.** Os itens
marcados como *proposta* ou *a decidir* não fazem parte das decisões e
precisam de confirmação antes da programação.

---

## 1. Sistema multiorganização

### Decisões

- Cada **organização** (prefeitura, órgão ou empresa) tem seu **espaço
  isolado**. Usuários, obras, orçamentos, contratos, medições, empresas
  contratadas, composições e insumos próprios, BDIs e cabeçalhos de uma
  organização não aparecem para as outras.
- As **bases oficiais** são **compartilhadas** entre todas as organizações:
  SINAPI, EMOP, SICRO, SICOR-MG, DER-ES, URBEL-BH, SUDECAP-BH e as demais
  fontes. Cada base é importada uma vez e fica disponível para todos.

### Impacto no sistema atual (levantamento, sem alteração)

Hoje o sistema atende uma organização só. Para separar os espaços:

| Hoje | Mudança necessária |
|---|---|
| `Usuario`, `Obra`, `Empresa`, `ItemProprio`, `ComposicaoVersao` (próprias), `BdiPerfil`, `CabecalhoRelatorio` não têm dono | Ganham o vínculo `organizacaoId` |
| `Empresa.cnpj` é único no sistema todo | Passa a ser único **por organização** (a mesma empreiteira pode estar cadastrada em várias prefeituras) |
| Orçamentos, contratos e medições herdam o espaço da obra | Continuam herdando, pela obra |
| `Fonte`, `BaseMensal`, `BaseRevisao`, `Preco`, `BaseComposicao` | Continuam globais (compartilhados) |
| Importação de bases oficiais feita pelo administrador | *A decidir:* restrita a um administrador da plataforma, já que afeta todas as organizações |

O isolamento precisa ser aplicado **no servidor, em toda consulta**, e não
apenas escondido nas telas. Recomenda-se que o filtro por organização fique
centralizado na camada de acesso a dados, com testes que tentem ler dados de
outra organização e falhem.

### A decidir

- Um usuário pode pertencer a mais de uma organização (por exemplo, um
  consultor que atende duas prefeituras)?
- Quem cria organizações novas: autoatendimento ou só o administrador da
  plataforma?
- Como os dados atuais de produção migram: tudo vira a primeira organização?

---

## 2. Mapa de obras

### 2.1 Duas versões

- **Versão logada:** dentro do sistema, para os usuários da organização.
  Mostra tudo o que a organização cadastrou, inclusive o que não é público.
- **Versão pública:** uma página aberta **por organização**, sem login.
  Mostra só o que foi liberado para publicação (seção 2.6).

### 2.2 O marcador é o LOCAL

- O ponto no mapa representa um **local**: escola, praça, posto de saúde,
  trecho de via etc. Ele não representa uma obra nem um contrato.
- Um local tem **várias obras e contratos** ao longo do tempo: construção,
  reforma e manutenção.
- Um contrato pode **atender vários locais**. Exemplo: um contrato de
  manutenção de várias escolas.

No modelo de dados isso exige:

- uma entidade **Local**, com nome, endereço, coordenadas (latitude e
  longitude) e organização;
- uma ligação **N:N entre contrato e local**. Hoje `Contrato` pertence a uma
  única `Obra`, e a `Obra` tem só endereço em texto.

*A decidir:* se a `Obra` continua existindo como agrupador entre o local e o
contrato, ou se o contrato se liga direto aos locais.

### 2.3 Situação por contrato e local

A situação é registrada **por contrato em cada local**. O mesmo contrato pode
estar em andamento numa escola e concluído em outra.

| Situação | Onde aparece |
|---|---|
| Não iniciada | Logada e pública |
| Em andamento | Logada e pública |
| Paralisada | Logada e pública |
| Concluída | Logada e pública |
| **Em orçamento** (obra sem contrato) | **Somente na versão logada** |

- Toda mudança de situação fica no **histórico**, com data, usuário e
  situação anterior.
- *Proposta para a cor do marcador* quando o local tem mais de um contrato:
  vale a situação mais crítica, nesta ordem: paralisada, em andamento, não
  iniciada, concluída. "Em orçamento" só aparece na versão logada e só quando
  o local não tem nenhum contrato.

### 2.4 Paralisação

Ao marcar um contrato como **paralisado** num local, são obrigatórios:

- data da paralisação;
- motivo;
- responsável pela paralisação;
- previsão de reinício.

**Alertas na versão logada:**

1. **Antes de completar um mês** de paralisação. A Lei 14.133/2021,
   art. 115, § 6º, determina que obra paralisada ou suspensa por mais de
   1 mês tenha **aviso público**, em sítio eletrônico oficial e em placa no
   local da obra, com o motivo, o responsável e a data prevista de reinício.
   *A decidir:* com quantos dias de antecedência o alerta aparece.
2. **Quando a previsão de reinício vencer** sem que o contrato tenha voltado
   para "em andamento".

O aviso de paralisação no mapa público ajuda a cumprir a divulgação, mas
**não substitui** a placa no local nem a publicação no sítio oficial que a
lei exige.

*A decidir:* se o aviso público mostra motivo, responsável e previsão de
reinício, que são os dados exigidos pelo § 6º. Se o responsável for uma
pessoa, aparece só o nome ou o cargo, nunca o CPF.

### 2.5 O que é público e o que nunca é

**Mostrado na versão pública** (só para obras liberadas):

- local (nome e posição no mapa);
- objeto do contrato;
- situação;
- número do contrato;
- empresa contratada e CNPJ;
- valor do contrato;
- prazos;
- percentual de medições fechadas;
- aviso de paralisação, quando houver.

**Nunca mostrado na versão pública:**

- orçamentos (planilhas, preços unitários, BDI);
- composições;
- contatos (e-mail, telefone, responsáveis da empresa);
- CPF de qualquer pessoa;
- observações internas.

A página pública deve ser montada a partir de uma **lista fechada de campos
permitidos**. Ela não deve reaproveitar consultas das telas logadas e depois
esconder campos. Assim, um campo novo no cadastro nunca vaza por descuido.

*A decidir:*

- **Percentual de medições fechadas:** a proposta é o valor acumulado das
  medições com situação "fechada" dividido pelo valor do contrato. Falta
  definir como calcular **por local** quando o contrato atende vários locais.
- **"Valor":** valor original do contrato ou valor atualizado com aditivos.
- **"Prazos":** prazo de execução, de vigência, ou os dois.

### 2.6 Publicação

- A publicação vem **desligada por padrão**.
- É liberada **obra a obra** por um **usuário autorizado**, por meio de uma
  nova permissão no cadastro de usuários.
- Ligar e desligar a publicação fica registrado na auditoria.
- Um local só aparece no mapa público se tiver pelo menos uma obra liberada.

### 2.7 Mapa

- Biblioteca **Leaflet** com mapas do **OpenStreetMap**.
- O provedor de mapas deve ser **fácil de trocar**: o endereço das camadas e
  a atribuição ficam numa configuração única, e não espalhados no código.
- O uso dos servidores públicos do OpenStreetMap segue a política de uso
  deles (atribuição visível e volume moderado). Se o volume crescer, basta
  trocar o provedor nessa configuração.
- *A decidir:* como obter as coordenadas do local. As opções são clicar no
  mapa, digitar latitude e longitude, ou buscar o endereço (geocodificação,
  que depende de outro serviço externo).
