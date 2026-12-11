# Backup do sistema

Há dois tipos de backup:

1. **Backup automático diário** do banco (GitHub Actions → Google Drive,
   criptografado, com retenção). Ver [Backup automático diário](#backup-automático-diário).
2. **Backup manual completo** (código + banco), obrigatório antes de cada
   etapa que mexe no banco de produção (regra abaixo e `CLAUDE.md`). O backup
   diário **não substitui** este.

## Regra (backup manual antes de mexer no banco)

**Antes de cada etapa que mexe no banco de produção** — migração, carga ou
correção de dados, mudança de estrutura — é feito um **backup novo e
completo** (código + banco), guardado no **Google Drive**.

- Cada backup vai numa **pasta nova**. Backups anteriores **nunca** são
  sobrescritos, renomeados ou apagados.
- Nome da pasta: `Backup Orçamento de Obras — AAAA-MM-DD HHMM UTC (commit) — antes de <etapa>`.
- A etapa só começa depois que o backup foi conferido e enviado.

## O que entra em cada backup

| Arquivo | Conteúdo |
|---|---|
| `orsaobra-<commit>.bundle` | Repositório Git completo, com histórico (`git bundle create … --all`) |
| `orsaobra-codigo-<commit>.zip` | Arquivos da versão (`git archive`) |
| `orsaobra-banco-producao-<instante>.dump.parteNN` | Banco de produção (pg_dump 18), em partes de 6,5 MB |
| `SHA256SUMS.txt` / `LEIA-ME.txt` | Conferência e instruções de restauração |

Não entram: senhas (`.env`, segredos do Cloudflare e do Neon) e o schema
`neon_auth`, que é do próprio Neon.

## Backup manual: como fazer (ambiente sem a porta 5432)

1. PostgreSQL 18 local (cliente e servidor do repositório oficial PGDG):
   ```sh
   apt-get install -y postgresql-common
   yes | /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh
   apt-get install -y postgresql-18
   pg_createcluster 18 backup -p 5433 && pg_ctlcluster 18 backup start
   su postgres -c "psql -p 5433 -c \"create role bk login superuser password 'bk'\""
   ```
2. URL de conexão da produção pela API do Neon (projeto `summer-credit-66484029`,
   branch `production`), sem exibir a senha:
   ```sh
   export PROD_DATABASE_URL=$(curl -s "https://console.neon.tech/api/v2/projects/summer-credit-66484029/connection_uri?branch_id=br-still-firefly-b67nwqey&database_name=neondb&role_name=neondb_owner&pooled=false" | python3 -c "import json,sys; print(json.load(sys.stdin)['uri'])")
   ```
3. Banco:
   ```sh
   NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt \
   BACKUP_LOCAL_URL=postgresql://bk:bk@localhost:5433/postgres \
   npx tsx scripts/backup-producao.ts <pasta> "antes-de-<etapa>"
   ```
   O script lê a produção numa única transação somente leitura e só termina
   sem erro se a estrutura, todas as linhas e a restauração do `.dump`
   conferirem com a produção. Ele nunca escreve na produção.
4. Código: `git bundle create orsaobra-<commit>.bundle --all` e
   `git archive --format=zip -o orsaobra-codigo-<commit>.zip HEAD`.
   **Antes do bundle**, garantir o histórico completo: se
   `git rev-parse --is-shallow-repository` responder `true` (cópia rasa,
   comum nos ambientes de nuvem), rodar `git fetch --unshallow origin`.
   **Depois**, conferir: `git clone <bundle> /tmp/conferir` deve funcionar e
   `git -C /tmp/conferir rev-list --count HEAD` deve mostrar todo o histórico.
5. Enviar tudo para uma **pasta nova** no Google Drive (o conector aceita
   até ~7 MB por arquivo; por isso o banco vai em partes).

## Backup manual: como restaurar

- **Código:** `git clone orsaobra-<commit>.bundle orsaobra` (ou republicar o
  commit pelo GitHub).
- **Banco:** juntar as partes (`cat …parte* > arquivo.dump`) e
  `pg_restore --no-owner -d <URL de um banco vazio> arquivo.dump`. O
  `LEIA-ME.txt` de cada backup traz os comandos e os SHA-256.
- Restaurar o banco **desfaz tudo o que foi lançado depois** do instante do
  backup.
- Para erros percebidos na hora, o Neon também permite voltar o banco a
  qualquer momento das últimas 6 horas (plano atual).

## Backup automático diário

### O que acontece todo dia

O workflow `.github/workflows/backup-diario.yml` roda às **03:17 de
Brasília** (o GitHub pode atrasar alguns minutos) e também pode ser
disparado à mão em *Actions → Backup diário do banco → Run workflow*.

1. **Exportação** — `pg_dump` 18 em formato *custom* com compactação zstd,
   numa transação somente leitura. As contagens da produção são tiradas no
   **mesmo instante** do `pg_dump` (snapshot exportado). Ficam de fora só as
   peças do próprio Neon que não existem num PostgreSQL comum: o schema
   `neon_auth` (vazio) e a extensão `pg_session_jwt` com o schema `auth`.
2. **Teste de restauração** — o arquivo é restaurado num PostgreSQL 18
   **vazio e descartável**, criado só para o job. O script confere tabela por
   tabela o número de linhas, mais índices, restrições, gatilhos, funções,
   views, sequências, extensões e migrações. Qualquer diferença é falha. O
   script recusa restaurar em hosts do Neon ou em banco que já tenha tabelas.
3. **Criptografia** — com [age](https://age-encryption.org), usando só a
   **chave pública**. A cópia sem criptografia é apagada do runner.
4. **Envio** — com `rclone`, para a pasta de backups do Google Drive. O
   envio é conferido (tamanho e hash calculado pelo Drive).
   - `diario/orsaobra-AAAA-MM-DDTHHMMZ.dump.age` (+ `.sha256` e `.contagens.txt`);
   - cópia em `semanal/` quando o semanal mais novo tem 7 dias ou mais;
   - cópia em `mensal/` no primeiro backup de cada mês.
5. **Retenção** — mantém os **7 diários, 4 semanais e 12 mensais** mais
   recentes. Só roda depois de o backup do dia ser enviado e conferido, e só
   apaga arquivos com o padrão `orsaobra-AAAA-MM-DDTHHMMZ.*` dentro dessas
   três subpastas. Os backups manuais (pastas "Backup Orçamento de Obras — …")
   não são tocados: o acesso do `rclone` (escopo `drive.file`) só enxerga o
   que ele mesmo criou.
6. **Aviso de falha** — se qualquer passo falhar, sai um e-mail (Resend, o
   mesmo serviço do sistema) com a etapa que falhou e o link da execução.

O repositório é **público** e os logs do Actions também: os scripts só
imprimem totais. URLs, host do banco, tokens, chaves e e-mails não aparecem
(segredos são mascarados pelo GitHub e a saída das ferramentas passa por um
filtro). Os scripts ficam em `scripts/backup-auto/`.

### Configuração (uma vez)

Todos os segredos ficam em **GitHub → Settings → Secrets and variables →
Actions → New repository secret**, cadastrados por você. Nada disso vai para
o código.

#### 1. Client ID do Google (Drive)

1. Em <https://console.cloud.google.com>, crie um projeto (ex.:
   `orsaobra-backup`).
2. *APIs e serviços → Biblioteca*: ative a **Google Drive API**.
3. *Google Auth Platform* (tela de consentimento OAuth): tipo **Externo**,
   preencha nome e e-mail. Em *Público*, clique em **Publicar app** para
   ficar **"Em produção"**. **Importante:** em "Teste", o token expira em
   7 dias e o backup passa a falhar. O escopo usado (`drive.file`) não exige
   verificação do Google.
4. *Clientes → Criar cliente*, tipo **App para computador**. Guarde o
   **ID do cliente** e a **chave secreta do cliente**.

#### 2. Token e pasta do Drive (no seu computador)

Instale o [rclone](https://rclone.org/install/) e rode (o navegador abre
para você autorizar com a sua conta Google):

```sh
rclone config create gdrive-backup drive \
  client_id=SEU_CLIENT_ID client_secret=SUA_CHAVE_SECRETA scope=drive.file
rclone mkdir "gdrive-backup:Backups automáticos — Orçamento de Obras"
rclone lsjson gdrive-backup: --dirs-only
```

- A pasta **precisa ser criada pelo rclone** (comando acima), não pelo site
  do Drive: com o escopo `drive.file`, o rclone só enxerga o que ele criou.
- O `ID` mostrado pelo `lsjson` é o **ID da pasta**.
- O token: `rclone config show gdrive-backup` mostra a linha
  `token = {...}`; copie o JSON inteiro, de `{` até `}`.

#### 3. Chave de criptografia (age)

Instale o [age](https://github.com/FiloSottile/age#installation) e rode:

```sh
age-keygen -o orsaobra-backup-chave.txt
```

- O comando mostra `Public key: age1...` — essa é a **chave pública**.
- O arquivo `orsaobra-backup-chave.txt` é a **chave privada**. Guarde-a num
  gerenciador de senhas **e** numa cópia offline (pendrive, papel).
  **Sem ela, nenhum backup pode ser aberto**; nem o GitHub nem o Drive têm
  como recuperá-la.

#### 4. Segredos do repositório

| Segredo | Valor |
|---|---|
| `NEON_BACKUP_URL` | URL de conexão **direta** (sem *pooling*) do branch de produção: Neon → *Connect* → desmarque *Connection pooling*. Termina em `?sslmode=require` |
| `BACKUP_AGE_PUBLIC_KEY` | A chave pública `age1…` |
| `RCLONE_DRIVE_CLIENT_ID` | ID do cliente (passo 1) |
| `RCLONE_DRIVE_CLIENT_SECRET` | Chave secreta do cliente (passo 1) |
| `RCLONE_DRIVE_TOKEN` | O JSON do token (passo 2) |
| `BACKUP_DRIVE_FOLDER_ID` | ID da pasta (passo 2) |
| `RESEND_API_KEY` | Chave da API do Resend. De preferência uma chave nova, só com permissão de envio |
| `BACKUP_EMAIL_REMETENTE` | O mesmo remetente usado pelo sistema (`EMAIL_REMETENTE`), do domínio verificado no Resend |
| `BACKUP_EMAIL_ALERTA` | O seu e-mail, que recebe os avisos de falha |

#### 5. Ambiente protegido para o teste de restauração

*GitHub → Settings → Environments → New environment* `restauracao`:

- **Required reviewers:** você (cada teste de restauração espera a sua
  aprovação);
- **Deployment branches:** só `main`;
- **Environment secrets:** `BACKUP_AGE_PRIVATE_KEY` = conteúdo inteiro do
  arquivo `orsaobra-backup-chave.txt`.

A chave privada fica **só** nesse ambiente; o backup diário usa apenas a
pública.

#### 6. Primeira execução

*Actions → Backup diário do banco → Run workflow*. Ao terminar, o resumo da
execução mostra o arquivo e as contagens, e a pasta do Drive passa a ter
`diario/`, `semanal/` e `mensal/`. Depois, *Actions → Teste de restauração do
backup → Run workflow* (aprove no ambiente `restauracao`) confere o caminho
inteiro: baixar do Drive, conferir o SHA-256, descriptografar e restaurar.

### Como restaurar um backup automático

**Nunca restaure por cima da produção.** Restaure num banco vazio, confira
e só então aponte o sistema para ele.

1. Baixe os três arquivos do backup escolhido (pelo site do Drive ou
   `rclone copy "gdrive-backup:Backups automáticos — Orçamento de Obras/diario/" . --include "orsaobra-2026-12-11T0617Z*"`).
2. Confira e descriptografe:
   ```sh
   sha256sum -c orsaobra-2026-12-11T0617Z.dump.age.sha256
   age -d -i orsaobra-backup-chave.txt -o orsaobra.dump orsaobra-2026-12-11T0617Z.dump.age
   ```
3. Restaure num banco **vazio** com `pg_restore` 18:
   - **teste local:** crie um banco vazio e rode
     `DESTINO_URL=postgresql://…/vazio scripts/backup-auto/restaurar-e-conferir.sh orsaobra.dump orsaobra-2026-12-11T0617Z.contagens.txt`
     (restaura e confere as contagens);
   - **recuperação de verdade:** no Neon, crie um banco novo e vazio
     (*Databases → New database*) e rode
     `pg_restore --no-owner --no-privileges --single-transaction -d "<URL do banco novo>" orsaobra.dump`.
     Confira o sistema contra ele e, só então, troque a URL do banco nos
     segredos do Cloudflare.
4. Lembre: restaurar **desfaz tudo o que foi lançado depois** do instante do
   backup. Para erros percebidos na hora, prefira antes a restauração do
   próprio Neon (últimas 6 horas).

### Manutenção

- **Falha avisada por e-mail:** abra o link, veja a etapa que falhou e
  rode de novo à mão depois de corrigir.
  - Token do Drive inválido (revogado, ou app voltou para "Teste"): refaça
    o passo 2 e atualize `RCLONE_DRIVE_TOKEN`.
- **Repositório público sem atividade:** o GitHub desativa workflows agendados
  depois de 60 dias sem atividade no repositório (avisa por e-mail antes).
  Para reativar: *Actions → Backup diário do banco → Enable workflow*.
- **Espaço no Drive:** cada backup tem cerca de 46 MB; com a retenção
  (até 23 backups) são cerca de 1 GB.
- **Trocar a chave age:** gere um par novo e atualize os dois segredos.
  Guarde a chave antiga enquanto existirem backups feitos com ela (até
  12 meses, por causa dos mensais).

## Migrações na produção

O deploy (GitHub Actions) **não** aplica migrações no banco de produção.
Depois do backup, aplicar com `scripts/migrar-neon-http.ts`, que registra em
`_prisma_migrations` como o `prisma migrate deploy` faria.

## Histórico (backups manuais)

| Data (UTC) | Commit | Motivo | Pasta no Drive |
|---|---|---|---|
| 2026-12-10 10:27 | 98d54ef | Backup inicial, antes de qualquer alteração (35 migrações) | Backup Orçamento de Obras — 2026-12-10 (98d54ef) |
| 2026-12-10 11:12 | 2815557 | Antes da multiorganização — etapa 1 (migração 20261210020000_organizacoes; 42 migrações) | Backup Orçamento de Obras — 2026-12-10 1112 UTC (2815557) — antes de multiorganização etapa 1 |
| 2026-12-10 12:34 | 8c2e7cf | Antes da multiorganização — etapa 2 (migração 20261210030000_organizacao_isolamento; 43 migrações) | Backup Orçamento de Obras — 2026-12-10 1234 UTC (8c2e7cf) — antes de multiorganização etapa 2 |
| 2026-12-10 15:28 | a5a5dba | Antes da multiorganização — etapa 3 (migração 20261210040000_cadastro_cnpj; 44 migrações) | Backup Orçamento de Obras — 2026-12-10 1528 UTC (a5a5dba) — antes de multiorganização etapa 3 |
| 2026-12-11 10:16 | 42fdc4f | Antes da multiorganização — etapa 4 (migração 20261211010000_permissoes_organizacao; 45 migrações). Bundle completo (113 commits), conferido com git clone; migração ensaiada antes na cópia restaurada | Backup Orçamento de Obras — 2026-12-11 1016 UTC (42fdc4f) — antes de multiorganização etapa 4 |

**Atenção — bundles dos três primeiros backups (98d54ef, 2815557, 8c2e7cf):**
foram gerados a partir de uma cópia rasa do repositório e **não podem ser
clonados sozinhos**. O código dessas versões continua recuperável pelo
`.zip` de cada backup, pelo GitHub e pelo bundle do backup de 15:28
(a5a5dba), que tem o histórico completo (111 commits) e foi conferido com
`git clone`. Os dumps do banco desses backups não são afetados. Os backups
antigos foram mantidos como estão.
