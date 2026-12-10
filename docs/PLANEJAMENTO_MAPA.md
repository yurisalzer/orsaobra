# Planejamento — Multiorganização e Mapa de Obras

Versão 2 — 10/12/2026 (respostas aos pontos em aberto da versão 1)

Este documento registra as decisões tomadas para dois módulos novos: o
sistema multiorganização e o mapa de obras. **Ainda não há código.** Os itens
marcados como *a decidir* ainda precisam de resposta antes da programação.

---

## 1. Sistema multiorganização

### 1.1 Decisões

- Cada **organização** (prefeitura, órgão ou empresa) tem seu **espaço
  isolado**. Usuários, obras, orçamentos, contratos, medições, empresas
  contratadas, composições e insumos próprios, BDIs e cabeçalhos de uma
  organização não aparecem para as outras.
- As **bases oficiais** são **compartilhadas** entre todas as organizações:
  SINAPI, EMOP, SICRO, SICOR-MG, DER-ES, URBEL-BH, SUDECAP-BH e as demais
  fontes. Cada base é importada uma vez e fica disponível para todos.
- Um usuário **pode pertencer a mais de uma organização**.
- Os dados atuais de produção passam a ser a primeira organização:
  **Prefeitura Municipal de Macaé**.

### 1.2 Perfis

| Perfil | Alcance |
|---|---|
| **Administrador geral** do sistema (o administrador e os usuários com perfil de administrador) | Cria organizações, libera usuários novos, importa as bases oficiais e tem acesso às obras de todas as organizações |
| **Gestor** da organização | Gerencia as permissões dos usuários da sua organização. Toda organização precisa ter **pelo menos um gestor** |
| Usuário da organização | Acessa o que o gestor liberar dentro da organização |
| **Usuário individual** (sem CNPJ) | Usa o sistema sozinho, sem acesso a obras de nenhuma organização |

### 1.3 Criação de organizações

- Só o administrador geral cria organizações e importa bases oficiais.
- Quando um usuário novo se cadastra informando um **CNPJ que ainda não
  existe**, o cadastro gera o **pedido** de uma organização nova. A
  organização só passa a existir **depois que o administrador liberar** o
  usuário.
- O usuário que fez o cadastro com o CNPJ novo é, a princípio, o primeiro
  gestor da organização. *A decidir:* confirmar isso.
- Usuário cadastrado **sem CNPJ** fica como usuário individual.

*A decidir:*

- Se um usuário novo informar o CNPJ de uma organização que **já existe**,
  ele entra como pedido de acesso a essa organização, a ser aprovado pelo
  gestor dela?
- O sistema impede tirar o último gestor de uma organização?

### 1.4 Impacto no sistema atual (levantamento, sem alteração)

Hoje o sistema atende uma organização só. Para separar os espaços:

| Hoje | Mudança necessária |
|---|---|
| `Usuario`, `Obra`, `Empresa`, `ItemProprio`, `ComposicaoVersao` (próprias), `BdiPerfil`, `CabecalhoRelatorio` não têm dono | Ganham o vínculo com a organização |
| `Usuario` tem permissões únicas no sistema (`usuario_permissao`) | Passa a ter vínculo e permissões **por organização**, porque um usuário pode estar em várias |
| O cadastro do usuário não tem CNPJ | Ganha o CNPJ, que decide entre organização e usuário individual |
| `Empresa.cnpj` (empresas contratadas) é único no sistema todo | Passa a ser único **por organização** (a mesma empreiteira pode estar cadastrada em várias prefeituras) |
| Orçamentos, contratos e medições herdam o espaço da obra | Continuam herdando, pela obra |
| `Fonte`, `BaseMensal`, `BaseRevisao`, `Preco`, `BaseComposicao` | Continuam globais (compartilhados) |

O isolamento precisa ser aplicado **no servidor, em toda consulta**, e não
apenas escondido nas telas. O filtro por organização deve ficar centralizado
na camada de acesso a dados, com testes que tentem ler dados de outra
organização e falhem.

---

## 2. Mapa de obras

### 2.1 Duas versões

- **Versão logada:** dentro do sistema, para os usuários da organização.
  Mostra tudo o que a organização cadastrou, inclusive o que está em
  orçamento.
- **Versão pública:** uma página aberta **por organização**, sem login.
  Mostra só o que foi liberado para publicação e só nas situações permitidas
  (seção 2.6).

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
contrato, ou se o contrato se liga direto aos locais. (Ponto 4 da versão 1,
ainda sem resposta.)

### 2.3 Situação por contrato e local

A situação é registrada **por contrato em cada local**. O mesmo contrato pode
estar em andamento numa escola e concluído em outra. Toda mudança de situação
fica no **histórico**, com data, usuário e situação anterior.

| Situação | Cor do marcador | Versão logada | Versão pública |
|---|---|---|---|
| Em orçamento (obra sem contrato) | Amarelo | Sim | **Não** |
| Não iniciada | *a decidir* | Sim | **Não** |
| Em andamento (em execução) | Verde | Sim | Sim |
| Paralisada | Vermelho | Sim | Sim |
| Suspensa | Vermelho | Sim | Sim |
| Concluída | Azul | Sim | Sim |

*A decidir:*

- a cor da situação **"não iniciada"** na versão logada;
- se **"suspensa"** exige os mesmos dados obrigatórios da paralisada
  (seção 2.4). "Suspensa" entrou nesta versão a partir das respostas.

### 2.4 Mais de um contrato no mesmo local

- Quando o local tem uma obra **concluída** e um **novo contrato**, o mapa
  mostra **dois marcadores**: um azul para a obra concluída e outro com a cor
  da situação do contrato vigente.
- Como os dois ficam na mesma coordenada, o mapa precisa afastá-los um pouco
  ou agrupá-los, para que os dois possam ser clicados.

*A decidir:* se o local tiver mais de uma obra concluída, aparece um
marcador azul por obra ou um só para todas.

### 2.5 Paralisação

Ao marcar um contrato como **paralisado** num local, são obrigatórios:

- data da paralisação;
- motivo;
- responsável pela paralisação;
- previsão de reinício.

**Alertas na versão logada:**

- O alerta aparece **somente quando o usuário registra uma paralisação**. Não
  há alerta antecipado para obras em andamento.
- A partir do registro, o alerta mostra a data em que a paralisação completa
  **um mês**. A Lei 14.133/2021, art. 115, § 6º, determina que obra
  paralisada ou suspensa por mais de 1 mês tenha **aviso público**, em sítio
  eletrônico oficial e em placa no local da obra, com o motivo, o responsável
  e a data prevista de reinício.
- Um segundo alerta aparece **quando a previsão de reinício vencer** sem que
  o contrato tenha voltado para "em andamento".

O mapa público mostra apenas a situação "paralisada" e **não cumpre sozinho**
o § 6º: a placa no local e a publicação no sítio oficial, com motivo,
responsável e data de reinício, continuam sendo obrigação da organização.

### 2.6 O que é público e o que nunca é

**Situações que aparecem na versão pública:** em andamento, paralisada,
suspensa e concluída. Obras em orçamento e contratos não iniciados **não
aparecem**.

**Campos mostrados** (só para obras liberadas):

- local (nome e posição no mapa);
- objeto do contrato;
- situação (**apenas a situação**, sem motivo, responsável ou previsão de
  reinício da paralisação);
- número do contrato;
- empresa contratada e CNPJ;
- valor do contrato (seção 2.7);
- prazos;
- percentual de medições fechadas.

**Nunca mostrado na versão pública:**

- orçamentos (planilhas, preços unitários, BDI);
- composições;
- contatos (e-mail, telefone, responsáveis da empresa);
- CPF de qualquer pessoa;
- observações internas;
- motivo, responsável e previsão de reinício da paralisação.

A página pública deve ser montada a partir de uma **lista fechada de campos
permitidos**. Ela não deve reaproveitar consultas das telas logadas e depois
esconder campos. Assim, um campo novo no cadastro nunca vaza por descuido.

*A decidir:* quais **prazos** são publicados: de execução, de vigência ou os
dois.

### 2.7 Valor e medições do contrato

- **Valor publicado** = valor contratual original + aditivos + reequilíbrios
  econômico-financeiros (reajustes, repactuações e revisões).
- **Cada contrato tem suas informações individualizadas.** O percentual de
  medições fechadas é calculado por contrato e não é repartido entre os
  locais. Quando o contrato atende vários locais, cada um mostra os dados do
  contrato inteiro.

O sistema ainda **não cadastra** aditivos nem reequilíbrios: hoje o contrato
tem só o valor original da planilha contratual. Esse cadastro precisa existir
antes de o valor publicado ficar completo.

*A decidir:* o percentual de medições fechadas é calculado sobre o valor
atualizado (com aditivos e reequilíbrios) ou sobre o valor original.

### 2.8 Publicação

- A publicação vem **desligada por padrão**.
- É liberada **obra a obra** por um **usuário autorizado**, por meio de uma
  nova permissão no cadastro de usuários.
- Ligar e desligar a publicação fica registrado na auditoria.
- Um local só aparece no mapa público se tiver pelo menos uma obra liberada
  numa situação pública.

### 2.9 Mapa e localização do local

- Biblioteca **Leaflet** com mapas do **OpenStreetMap**.
- O provedor de mapas deve ser **fácil de trocar**: o endereço das camadas e
  a atribuição ficam numa configuração única, e não espalhados no código.
- O uso dos servidores públicos do OpenStreetMap segue a política de uso
  deles (atribuição visível e volume moderado). Se o volume crescer, basta
  trocar o provedor nessa configuração.

No cadastro do local, o usuário pode definir a posição de três formas:

1. **Digitando** latitude e longitude.
2. **Clicando no mapa.**
3. **Buscando pelo endereço.** A busca mostra uma **localização estimada**,
   que o usuário confirma clicando no mapa.

Em todos os casos, a posição só é gravada quando o usuário clica em
**Salvar**.

A busca por endereço (geocodificação) depende de um serviço externo. Assim
como o provedor de mapas, ele deve ficar numa configuração fácil de trocar.
O serviço público do OpenStreetMap (Nominatim) tem limite de uma consulta por
segundo e exige identificação do sistema.
