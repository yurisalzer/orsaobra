#!/usr/bin/env bash
# Restaura um .dump num banco VAZIO e confere as contagens com as da produção.
# Nunca restaura na produção: recusa hosts do Neon, a URL da produção e
# qualquer banco que já tenha tabelas.
#
# Uso: DESTINO_URL=... restaurar-e-conferir.sh <arquivo.dump> [contagens-esperadas.txt]
source "$(dirname "$0")/comum.sh"

[ $# -ge 1 ] || falha "uso: restaurar-e-conferir.sh <arquivo.dump> [contagens.txt]"
: "${DESTINO_URL:?defina DESTINO_URL (banco vazio e descartável)}"
DUMP=$1
ESPERADAS=${2:-}
[ -s "$DUMP" ] || falha "arquivo $DUMP não existe ou está vazio"

# 1. travas contra restaurar na produção
case "$DESTINO_URL" in *neon.tech*) falha "o destino é um banco do Neon; a restauração de teste só roda num banco descartável" ;; esac
[ -z "${NEON_BACKUP_URL:-}" ] || [ "$DESTINO_URL" != "$NEON_BACKUP_URL" ] || falha "o destino é a produção"
tabelas=$(psql_url "$DESTINO_URL" -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r','p','v','m') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'" 2>&1 | filtrar) \
  || falha "não conectou ao banco de destino: $tabelas"
[ "$tabelas" = 0 ] || falha "o banco de destino não está vazio ($tabelas tabelas); use um banco novo"

# 2. restauração numa transação só: qualquer erro desfaz tudo
log "restaurando no banco vazio…"
executar "$PG_BIN/pg_restore" --dbname="$DESTINO_URL" --no-owner --no-privileges \
  --single-transaction --exit-on-error "$DUMP" || falha "pg_restore falhou"

# 3. contagens no banco restaurado
OBTIDAS=$(mktemp)
psql_url "$DESTINO_URL" -f "$DIR_SCRIPTS/contagens.sql" > "$OBTIDAS" 2>&1 || falha "contagens falharam: $(tail -2 "$OBTIDAS" | filtrar)"
log "restaurado: $(resumo_contagens "$OBTIDAS")"

if [ -n "$ESPERADAS" ]; then
  # não mostra o diff (nomes de tabelas): só quantas linhas divergem
  if ! diff -q "$ESPERADAS" "$OBTIDAS" > /dev/null; then
    n=$(diff "$ESPERADAS" "$OBTIDAS" | grep -c '^[<>]' || true)
    falha "o banco restaurado difere da produção ($n linhas de conferência divergentes)"
  fi
  log "conferido: contagens e estrutura iguais às da produção no instante do backup"
fi
rm -f "$OBTIDAS"
