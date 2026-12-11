# Planejamento — Multiorganização e Mapa de Obras

Versão 7 — 10/12/2026 (contrato herda a opção do orçamento)

Este documento registra as decisões tomadas para dois módulos novos: o
sistema multiorganização e o mapa de obras. A implementação segue as etapas
da seção 3. Nesta versão não há pontos em aberto.

---

## 1. Sistema multiorganização

### 1.1 Decisões

- Cada **organização** (prefeitura, órgão ou empresa) tem seu **espaço
  isolado**. Usuários, locais, orçamentos, contratos, medições, empresas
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
| **Administrador geral** do sistema (o administrador e os usuários com perfil de administrador) | Cria organizações, libera usuários novos, importa as bases oficiais, tem acesso às obras de todas as organizações e pode trocar o gestor de qualquer organização |
| **Gestor** da organização | Gerencia as permissões dos usuários da sua organização e aprova os pedidos de acesso a ela |
| Usuário da organização | Acessa o que o gestor liberar dentro da organização |
| **Usuário individual** (sem CNPJ) | Usa o sistema sozinho, sem acesso a obras de nenhuma organização |

### 1.3 Cadastro, organizações e gestores

- Só o administrador geral cria organizações e importa bases oficiais.
- Usuário cadastrado **com um CNPJ novo**: o cadastro gera o **pedido** de uma
  organização nova. A organização só passa a existir **depois que o
  administrador liberar** o usuário. Esse usuário se torna o **primeiro
  gestor** da organização.
- Usuário cadastrado **com o CNPJ de uma organização que já existe**: o
  cadastro vira um **pedido de acesso** a essa organização, aprovado pelo
  gestor dela.
- Usuário cadastrado **sem CNPJ**: fica como usuário individual.
- **Troca de gestor:**
  - o administrador geral pode trocar o gestor de qualquer organização;
  - o próprio gestor pode passar a função a outro usuário da organização e
    depois retirá-la de si mesmo.
- Toda organização precisa ter **pelo menos um gestor**. O sistema **impede
  retirar o último gestor**. Só o administrador geral pode fazer isso.

### 1.4 Impacto no sistema atual (levantamento, sem alteração)

Hoje o sistema atende uma organização só. Para separar os espaços:

| Hoje | Mudança necessária |
|---|---|
| `Usuario`, `Empresa`, `ItemProprio`, `ComposicaoVersao` (próprias), `BdiPerfil`, `CabecalhoRelatorio` não têm dono | Ganham o vínculo com a organização |
| `Usuario` tem permissões únicas no sistema (`usuario_permissao`) | Passa a ter vínculo, papel de gestor e permissões **por organização**, porque um usuário pode estar em várias |
| O cadastro do usuário não tem CNPJ | Ganha o CNPJ, que decide entre organização nova, pedido de acesso ou usuário individual |
| `Empresa.cnpj` (empresas contratadas) é único no sistema todo | Passa a ser único **por organização** (a mesma empreiteira pode estar cadastrada em várias prefeituras) |
| `Obra` agrupa orçamentos e contratos; `Orcamento` e `Contrato` pertencem obrigatoriamente a uma `Obra` | Orçamento e contrato passam a se ligar aos **locais**; a `Obra` vira agrupador administrativo criado no início da execução (seção 2.2) |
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
  (seção 2.7).

### 2.2 O marcador é o LOCAL; o contrato se liga direto aos locais

- O ponto no mapa representa um **local**: escola, praça, posto de saúde,
  trecho de via etc.
- Um local tem **vários contratos** ao longo do tempo: construção, reforma e
  manutenção.
- Um contrato pode **atender vários locais**. Exemplo: um contrato de
  manutenção de várias escolas.
- **O contrato se liga direto aos locais.** A `Obra` deixa de ser o
  intermediário entre local e contrato.
- **O orçamento também se liga ao local.** É assim que ele aparece no mapa
  "em orçamento", antes de existir contrato ou obra.
- **A obra só existe depois de iniciada.** Ela continua no sistema como
  **agrupador administrativo** (processo, órgão solicitante, cabeçalho dos
  relatórios), fora do mapa, e é criada no **início da execução**.

Ciclo de vida:

```
Local ── orçamento (em elaboração → fechado)
      └─ contrato (não iniciado) ── início da execução ──► cria a Obra
                                                          e publica no mapa
```

No modelo de dados isso exige:

- uma entidade **Local**, com nome, endereço, coordenadas (latitude e
  longitude) e organização;
- uma ligação **N:N entre contrato e local**;
- uma ligação **entre orçamento e local** (ou locais);
- a `Obra` deixa de ser obrigatória para orçamento e contrato.

**Migração dos dados atuais (Prefeitura Municipal de Macaé):** hoje todo
orçamento e todo contrato pertence a uma `Obra`. Na migração, cada obra
existente gera um local com o mesmo endereço, ainda sem coordenadas, e os
orçamentos e contratos passam a apontar para ele. As obras que já têm
contrato iniciado permanecem como agrupador. As coordenadas serão informadas
depois, pelo cadastro do local.

### 2.3 Situação e cores

A situação de cada contrato é registrada **em cada local** que ele atende. O
mesmo contrato pode estar em andamento numa escola e concluído em outra.
Toda mudança de situação fica no **histórico**, com data, usuário e situação
anterior.

| Situação | Cor do marcador | Versão logada | Versão pública |
|---|---|---|---|
| Em orçamento (orçamento em elaboração, sem contrato) | Amarelo | Sim | **Não** |
| Orçamento finalizado, ainda sem contrato | **Roxo** | Sim | **Não** |
| Contrato não iniciado | **Roxo** | Sim | **Não** |
| Em andamento (em execução) | Verde | Sim | Sim |
| Paralisada ou suspensa | Vermelho | Sim | Sim |
| Concluída | Azul | Sim | Sim |

"Orçamento finalizado" é o orçamento cuja revisão está com situação
**fechada**, que já existe no sistema.

### 2.4 Vários contratos no mesmo local

- Quando o local tem obra **concluída** e um **novo contrato**, o mapa
  mostra **dois marcadores**: um azul para o que foi concluído e outro com a
  cor da situação do contrato vigente.
- Se o local tiver **várias obras concluídas**, aparece **um único marcador
  azul** para todas.
- Como os marcadores ficam na mesma coordenada, o mapa precisa afastá-los um
  pouco ou agrupá-los, para que os dois possam ser clicados.

### 2.5 Paralisação e suspensão

- **Paralisada** e **suspensa** são tratadas pelo sistema como
  **sinônimos**: mesma situação, mesma cor e mesmas regras.
- Ao lançar a paralisação, são obrigatórios:
  - data da paralisação;
  - motivo;
  - responsável pela paralisação.
- A **previsão de reinício não é pedida** no lançamento.
- O **reinício** é uma **ação separada**. Só depois de lançado ele aparece no
  mapa e o contrato volta para "em andamento".

**Alerta na versão logada:**

- O alerta aparece **somente quando o usuário lança uma paralisação**. Não há
  alerta antecipado para obras em andamento.
- O alerta mostra a data em que a paralisação completa **um mês**. A Lei
  14.133/2021, art. 115, § 6º, determina que obra paralisada ou suspensa por
  mais de 1 mês tenha **aviso público**, em sítio eletrônico oficial e em
  placa no local da obra, com o motivo, o responsável e a **data prevista
  para o reinício**.
- Como não há previsão de reinício, deixa de existir o alerta de "previsão
  vencida" da versão 2.

**Atenção:** o § 6º exige que o aviso público traga a data prevista de
reinício. O sistema não guardará essa data, e o mapa público mostra só a
situação. A organização continua responsável por publicar essa data na placa
e no sítio oficial.

### 2.6 Prazos

Os dois prazos são publicados, e se comportam de forma diferente durante a
paralisação:

| Prazo | Durante a paralisação |
|---|---|
| **Execução** | **Para de correr.** O término previsto é empurrado pelos dias paralisados |
| **Vigência** (contratual) | **Continua correndo** normalmente |

Hoje o contrato tem a data da ordem de serviço e os prazos em dias. O
término previsto da execução passa a ser calculado assim: início, mais o
prazo, mais os dias paralisados.

Os **aditivos de prazo** também empurram os términos de execução e de
vigência. Eles serão criados no módulo de aditivos (seção 2.8).

### 2.7 O que é público e o que nunca é

**Situações que aparecem na versão pública:** em andamento, paralisada ou
suspensa, e concluída. Obras em orçamento, orçamentos finalizados e contratos
não iniciados **não aparecem**.

**Campos mostrados** (só para contratos liberados):

- local (nome e posição no mapa);
- objeto do contrato;
- situação (**apenas a situação**);
- número do contrato;
- empresa contratada e CNPJ;
- valor atualizado do contrato (seção 2.8);
- prazos de execução e de vigência (seção 2.6);
- percentual de medições fechadas.

**Nunca mostrado na versão pública:**

- orçamentos (planilhas, preços unitários, BDI);
- composições;
- contatos (e-mail, telefone, responsáveis da empresa);
- CPF de qualquer pessoa;
- observações internas;
- data, motivo e responsável da paralisação.

A página pública deve ser montada a partir de uma **lista fechada de campos
permitidos**. Ela não deve reaproveitar consultas das telas logadas e depois
esconder campos. Assim, um campo novo no cadastro nunca vaza por descuido.

### 2.8 Valor e medições do contrato

- **Valor atualizado** = valor contratual original + aditivos + reequilíbrios
  econômico-financeiros (reajustes, repactuações e revisões). É esse valor
  que é publicado.
- **Percentual de medições fechadas** = valor acumulado das medições fechadas
  ÷ **valor atualizado**.
- **Cada contrato tem suas informações individualizadas.** Os valores não são
  repartidos entre os locais. Quando o contrato atende vários locais, cada um
  mostra os dados do contrato inteiro.

**Aditivos e reequilíbrios econômico-financeiros serão criados no sistema**
como módulo próprio. Hoje o contrato tem só o valor original da planilha
contratual. Até esse módulo existir, o valor atualizado é igual ao original,
e o percentual é calculado sobre ele.

### 2.9 Publicação e opção "Exibir no mapa público"

**Opção "Exibir no mapa público"**

- **Todo orçamento e todo contrato** tem uma opção para **habilitar ou
  desabilitar** suas informações no mapa.
- A opção vale **somente para o mapa público**. O mapa logado mostra sempre
  todos os orçamentos e contratos da organização, com a opção ligada ou
  desligada.
- A opção vem **habilitada** em orçamentos e contratos novos.
- Na migração dos dados atuais de **Macaé**, a opção começa **habilitada**.
- A opção pode ser ligada e desligada a qualquer momento por um **usuário
  autorizado**, com uma nova permissão no cadastro de usuários. Cada mudança
  fica registrada na auditoria.

**Quando um contrato aparece no mapa público**

As duas condições precisam valer ao mesmo tempo:

1. a opção está **habilitada**;
2. a execução **foi iniciada** (situação em andamento, paralisada ou
   concluída).

- Quando um **usuário autorizado** lança o início da execução de um contrato
  com a opção habilitada, ele passa a aparecer no mapa público. O lançamento
  do início também fica registrado na auditoria.
- Orçamentos e contratos não iniciados **nunca** aparecem no mapa público,
  mesmo com a opção habilitada.
- Um local só aparece no mapa público se tiver pelo menos um contrato que
  atenda às duas condições.

- Como orçamentos nunca aparecem no mapa público, a opção no orçamento não
  tem efeito enquanto ele for só orçamento. O **contrato gerado a partir do
  orçamento herda a opção** escolhida nele, e depois ela pode ser alterada
  no próprio contrato.

### 2.10 Mapa e localização do local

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

---

## 3. Etapas de implementação

Cada etapa é publicada e testada antes da seguinte. Antes de cada etapa que
mexe no banco de produção é feito um backup novo (`docs/BACKUP.md`).

### Multiorganização

| Etapa | Conteúdo | Situação |
|---|---|---|
| **1. Fundação** | Tabelas de organização e de membros (com a marca de gestor); dono (`organizacao_id`) em obras, empresas, itens próprios, BDIs e cabeçalhos; Prefeitura Municipal de Macaé criada com todos os dados e usuários atuais; tela "Organizações" para o administrador | Concluída (10/12/2026) |
| **2. Isolamento** | Filtro por organização em todas as consultas do servidor; escolha da organização ativa por quem participa de mais de uma; testes que tentam ler dados de outra organização | Concluída (10/12/2026) |
| **3. Cadastro com CNPJ** | Campo CNPJ no cadastro; pedido de organização nova (liberado pelo administrador); pedido de acesso a organização existente (aprovado pelo gestor); usuário individual | Concluída (10/12/2026) |
| 4. Gestores e permissões | Permissões por organização; gestor administra os usuários da sua organização; troca de gestor; bloqueio da retirada do último gestor | Concluída (11/12/2026) |

**Regras da etapa 1** (fundação):

- ~~O dono dos registros novos é preenchido pelo banco com a organização
  padrão (Macaé).~~ Retirada na etapa 2: o servidor grava a organização
  ativa e o banco recusa registro sem dono.
- Usuários criados pelo administrador, ou liberados por ele após o
  autocadastro, entram na organização padrão.
- Os gestores iniciais de Macaé são os usuários com a permissão "Usuários e
  permissões". A marca de gestor ainda não dá nenhum poder novo (etapa 4).
- O CNPJ de Macaé não é inventado: fica em branco até o administrador
  informar na tela "Organizações".
- A unicidade do CNPJ das empresas contratadas e do nome do perfil de BDI
  passa a valer por organização.

**Como ficou a etapa 2** (isolamento):

- **Organização ativa.** Cada usuário trabalha numa organização por vez. Quem
  participa de mais de uma (e o administrador geral, que vê todas as ativas)
  escolhe no seletor do topo; a troca volta ao início. Sem escolha, vale a
  primeira de que é membro. Quem não pertence a nenhuma organização ativa vê
  a página "Sem organização".
- **Leitura.** Listas, painel inicial, busca de itens, conferência de códigos
  na importação, "usado em" e as páginas por endereço mostram só os registros
  da organização ativa. Orçamento, contrato, obra, empresa, BDI, cabeçalho ou
  item próprio de outra organização é tratado como "não encontrado" — também
  para o administrador.
- **Escrita.** Todo registro novo recebe a organização ativa. Alterar,
  arquivar, excluir ou usar como referência (obra, BDI, cabeçalho, empresa,
  item próprio, componente de composição, obra de destino da cópia) só vale
  para registros da mesma organização.
- **Compartilhamento.** A lista de usuários do botão "Acesso" e a concessão
  de acesso ficam restritas aos membros da organização do orçamento/contrato.
- **Unicidade por organização.** Nome e cabeçalho padrão (um por
  organização), CNPJ de empresa, nome de BDI e número de contrato (este por
  gatilho no banco, pois o contrato pertence à organização pela obra).
- **Compartilhados entre todas as organizações (por decisão):** bases de
  referência oficiais (SINAPI, EMOP etc.) e suas importações, e os regimes de
  execução do contrato.
- **Limite conhecido:** o código de item próprio continua único no sistema
  inteiro (índice da tabela de itens). Se outra organização já usa o código,
  a mensagem diz apenas que o código "não está disponível", sem revelar o
  item. Tornar o código único por organização fica para quando for preciso.
- ~~**Ainda globais até a etapa 4:** as permissões e a tela de usuários (o
  administrador geral é quem tem "Usuários e permissões").~~ Por organização
  desde a etapa 4.

**Como ficou a etapa 3** (cadastro com CNPJ):

- **Cadastro.** A tela "Criar conta" tem a seção opcional "Organização", com o
  CNPJ e o nome da organização. Com o CNPJ, o nome é obrigatório sempre, para
  que a resposta não revele se a organização já usa o sistema.
- **CNPJ de organização existente → pedido de acesso.** Depois da confirmação
  do e-mail, os gestores ativos da organização são avisados e decidem na
  página "Pedidos de acesso" (menu "Cadastros", visível para gestores e para
  o administrador geral). Se a organização não tiver gestor ativo, o aviso vai
  ao administrador geral. Aprovar ativa o usuário e o inclui como membro;
  recusar mantém a conta sem acesso. O usuário é avisado por e-mail nos dois
  casos. O administrador geral também pode aprovar, pela mesma página ou
  marcando "Ativo" em "Usuários e permissões".
- **CNPJ novo → pedido de organização nova.** A organização só é criada
  quando o administrador geral libera o usuário ("Ativo" em "Usuários e
  permissões"); o solicitante vira o primeiro gestor. Os pedidos pendentes
  aparecem também na tela "Organizações". Outros pedidos de organização nova
  com o mesmo CNPJ passam, nesse momento, a ser pedidos de acesso à
  organização criada.
- **Sem CNPJ → usuário individual.** Ao ser liberado pelo administrador, o
  usuário ganha um **espaço individual** (organização do tipo individual, só
  com ele), onde os seus orçamentos ficam isolados como os de qualquer
  organização. Espaços individuais não têm CNPJ, não aparecem na tela
  "Organizações" nem no seletor do administrador geral.
- **Usuário criado pelo administrador** entra na organização ativa de quem o
  cria.
- ~~**Permissões continuam globais até a etapa 4.** O usuário aprovado pelo
  gestor entra sem permissões; o administrador geral é avisado por e-mail e
  as define em "Usuários e permissões".~~ Mudou na etapa 4 (abaixo).

**Como ficou a etapa 4** (gestores e permissões):

- **Permissões por organização.** As permissões de uso (consulta, orçamentos,
  relatórios, composições, BDI, cabeçalhos, medições) passam a valer por
  organização: a mesma pessoa pode ser "Orçamentista" numa e só "Leitor" em
  outra. Vale a organização escolhida no topo da página. A migração copiou as
  permissões de cada usuário para a organização de que ele já era membro, sem
  mudar o acesso de ninguém.
- **Administrador do sistema.** "Usuários e permissões" deixou de ser uma
  caixa entre as outras: virou a marca "Administrador do sistema", que dá todas
  as permissões em todas as organizações, a importação de bases, a tela
  "Organizações" e a liberação de cadastros. Só um administrador marca ou
  retira outro, e ninguém retira a marca de si mesmo.
- **Gestor administra a sua organização.** O gestor vê "Usuários e
  Permissões" com os membros da organização ativa: marca e desmarca as
  permissões, aplica modelos (Leitor, Orçamentista, Completo), passa a função
  de gestor a outro membro e remove membros. Ativar ou desativar contas,
  redefinir senha e criar usuários continuam com o administrador do sistema.
  Espaços individuais não têm gestão de membros.
- **Último gestor.** O sistema recusa retirar a função ou remover o último
  gestor de uma organização; a mensagem pede para passar a função antes. Só
  o administrador do sistema pode deixar uma organização sem gestor.
- **Permissões iniciais.** Ao aprovar um pedido de acesso ("Pedidos de
  acesso") ou liberar um cadastro, quem decide escolhe as permissões iniciais
  (nenhuma ou um modelo). O administrador não recebe mais o e-mail para
  definir as permissões de quem o gestor aprovou.
- Toda mudança (permissão, gestor, remoção, administrador) fica registrada
  na auditoria.
