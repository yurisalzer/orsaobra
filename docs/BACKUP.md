# Backup do sistema

## Regra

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

## Como fazer (ambiente sem a porta 5432)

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

## Como restaurar

- **Código:** `git clone orsaobra-<commit>.bundle orsaobra` (ou republicar o
  commit pelo GitHub).
- **Banco:** juntar as partes (`cat …parte* > arquivo.dump`) e
  `pg_restore --no-owner -d <URL de um banco vazio> arquivo.dump`. O
  `LEIA-ME.txt` de cada backup traz os comandos e os SHA-256.
- Restaurar o banco **desfaz tudo o que foi lançado depois** do instante do
  backup.
- Para erros percebidos na hora, o Neon também permite voltar o banco a
  qualquer momento das últimas 6 horas (plano atual).

## Migrações na produção

O deploy (GitHub Actions) **não** aplica migrações no banco de produção.
Depois do backup, aplicar com `scripts/migrar-neon-http.ts`, que registra em
`_prisma_migrations` como o `prisma migrate deploy` faria.

## Histórico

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
