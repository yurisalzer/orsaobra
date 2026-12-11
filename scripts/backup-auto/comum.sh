# shellcheck shell=bash disable=SC2034
# Funções comuns aos scripts do backup automático (ver docs/BACKUP.md).
# O repositório é público e os logs do GitHub Actions também: nada aqui pode
# imprimir URL de conexão, token, chave ou e-mail. Toda saída de ferramenta
# externa passa por `filtrar`.

set -Eeuo pipefail
umask 077

PG_BIN="${PG_BIN:-/usr/lib/postgresql/18/bin}"
# Padrão dos nomes dos backups: orsaobra-2026-12-11T0617Z.dump.age
PADRAO_BACKUP='^orsaobra-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{4}Z\.dump\.age$'
DIR_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log() { printf '%s  %s\n' "$(date -u +%H:%M:%S)" "$*"; }
falha() { log "ERRO: $*" >&2; exit 1; }

# Esconde URLs de conexão, tokens OAuth e chaves age em qualquer texto.
filtrar() {
  sed -E \
    -e 's#postgres(ql)?://[^[:space:]"'"'"']*#<url-oculta>#g' \
    -e 's#[A-Za-z0-9._-]+\.neon\.tech#<host-oculto>#g' \
    -e 's#("?(access_token|refresh_token|client_secret)"?[[:space:]]*[:=][[:space:]]*"?)[^",[:space:]]+#\1<oculto>#g' \
    -e 's#AGE-SECRET-KEY-[0-9A-Z]+#<chave-oculta>#g'
}

# Executa um comando mostrando só a saída filtrada; devolve o código do comando.
executar() {
  local codigo
  set +e
  "$@" 2>&1 | filtrar
  codigo=${PIPESTATUS[0]}
  set -e
  return "$codigo"
}

# psql sem ler ~/.psqlrc, sem cabeçalhos, parando no primeiro erro.
psql_url() { "$PG_BIN/psql" "$1" -X -q -A -t -v ON_ERROR_STOP=1 "${@:2}"; }

# Resumo seguro de um arquivo de contagens (sem nomes de tabelas).
resumo_contagens() {
  awk -F'|' '
    $1=="tabela" {t++; l+=$3}
    $1=="migracoes" {m=$2}
    END {printf "%d tabelas, %d linhas, %d migrações", t, l, m}' "$1"
}
