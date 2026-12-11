#!/usr/bin/env bash
# Exporta o banco de produção com pg_dump e registra as contagens do MESMO
# instante (snapshot exportado), para a conferência depois da restauração.
#
# Uso: NEON_BACKUP_URL=... exportar.sh <pasta-de-saída> <nome-base>
# Gera <pasta>/<nome-base>.dump e <pasta>/<nome-base>.contagens.txt.
# Só lê a produção (transação somente leitura).
source "$(dirname "$0")/comum.sh"

[ $# = 2 ] || falha "uso: exportar.sh <pasta> <nome-base>"
: "${NEON_BACKUP_URL:?defina NEON_BACKUP_URL}"
PASTA=$1
NOME=$2
DUMP="$PASTA/$NOME.dump"
CONTAGENS="$PASTA/$NOME.contagens.txt"
mkdir -p "$PASTA"
[ ! -e "$DUMP" ] || falha "$DUMP já existe; não sobrescrevo"

# 1. o pg_dump precisa ser da mesma versão principal do servidor ou mais nova
servidor=$(psql_url "$NEON_BACKUP_URL" -c "SHOW server_version_num" 2>&1 | filtrar) || falha "não conectou ao banco: $servidor"
cliente=$("$PG_BIN/pg_dump" --version | grep -oE '[0-9]+' | head -1)
[[ "$servidor" =~ ^[0-9]+$ ]] || falha "resposta inesperada do servidor"
(( servidor / 10000 <= cliente )) || falha "servidor PostgreSQL $((servidor / 10000)) é mais novo que o pg_dump $cliente"
log "servidor PostgreSQL $((servidor / 10000)); pg_dump $cliente"

# 2. transação somente leitura que exporta o snapshot e fica aberta até o fim
coproc PSQL { psql_url "$NEON_BACKUP_URL" 2>&1; }
ENTRADA_PSQL=${PSQL[1]}
fechar_psql() { exec {ENTRADA_PSQL}>&- 2>/dev/null || true; }
trap fechar_psql EXIT
echo "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();" >&"${PSQL[1]}"
read -t 60 -r SNAPSHOT <&"${PSQL[0]}" || falha "não obteve o snapshot"
[[ "$SNAPSHOT" =~ ^[0-9A-F-]+$ ]] || falha "snapshot inválido: $(echo "$SNAPSHOT" | filtrar)"

# 3. pg_dump no snapshot. Fica de fora o que é do próprio Neon e não existe
#    num PostgreSQL comum: schema neon_auth (Neon Auth) e a extensão
#    pg_session_jwt com o schema auth que ela cria.
log "exportando (pg_dump, formato custom, zstd)…"
executar "$PG_BIN/pg_dump" "$NEON_BACKUP_URL" --snapshot="$SNAPSHOT" \
  --format=custom --compress=zstd:9 --no-owner --no-privileges \
  --exclude-schema=neon_auth --exclude-schema=auth --exclude-extension=pg_session_jwt \
  --file="$DUMP" || falha "pg_dump falhou"

# 4. contagens no mesmo snapshot
{ cat "$DIR_SCRIPTS/contagens.sql"; printf '%s\n' '\echo __FIM__'; } >&"${PSQL[1]}"
: > "$CONTAGENS"
fim=0
while read -t 600 -r linha <&"${PSQL[0]}"; do
  [ "$linha" = "__FIM__" ] && { fim=1; break; }
  printf '%s\n' "$linha" >> "$CONTAGENS"
done
[ $fim = 1 ] || falha "as contagens não terminaram: $(tail -2 "$CONTAGENS" | filtrar)"
grep -q '^tabela|' "$CONTAGENS" || falha "contagens vazias"
echo "COMMIT;" >&"${PSQL[1]}"
fechar_psql
wait "$PSQL_PID" 2>/dev/null || true
trap - EXIT

# 5. o arquivo tem os dados de todas as tabelas contadas
tabelas=$(grep -c '^tabela|' "$CONTAGENS")
dados=$("$PG_BIN/pg_restore" --list "$DUMP" | grep -c ' TABLE DATA ' || true)
[ "$dados" = "$tabelas" ] || falha "o arquivo tem dados de $dados tabelas, a produção tem $tabelas"
log "exportado: $(du -h "$DUMP" | cut -f1); $(resumo_contagens "$CONTAGENS")"
