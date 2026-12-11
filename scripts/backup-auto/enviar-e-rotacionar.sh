#!/usr/bin/env bash
# Envia o backup criptografado ao Google Drive (rclone) e aplica a retenção:
# 7 diários, 4 semanais e 12 mensais.
#
# Uso: enviar-e-rotacionar.sh <pasta-local> <nome-base>
#   <pasta-local> tem <nome-base>.dump.age, .dump.age.sha256 e .contagens.txt
#   BACKUP_REMOTO: remoto do rclone (padrão "gdrive:", configurado por variáveis
#   de ambiente RCLONE_CONFIG_GDRIVE_*; a raiz é a pasta de backups).
#
# Segurança da retenção:
#   - só roda depois de o envio do dia ser conferido (tamanho e hash no Drive);
#   - só apaga arquivos com o padrão orsaobra-AAAA-MM-DDTHHMMZ.* dentro de
#     diario/, semanal/ e mensal/; nunca apaga o backup de hoje.
source "$(dirname "$0")/comum.sh"

[ $# = 2 ] || falha "uso: enviar-e-rotacionar.sh <pasta> <nome-base>"
PASTA=$1
NOME=$2
REMOTO=${BACKUP_REMOTO:-gdrive:}
MANTER_DIARIOS=${MANTER_DIARIOS:-7}
MANTER_SEMANAIS=${MANTER_SEMANAIS:-4}
MANTER_MENSAIS=${MANTER_MENSAIS:-12}
[[ "$NOME.dump.age" =~ $PADRAO_BACKUP ]] || falha "nome fora do padrão: $NOME"
ARQUIVOS=("$NOME.dump.age" "$NOME.dump.age.sha256" "$NOME.contagens.txt")
for f in "${ARQUIVOS[@]}"; do [ -s "$PASTA/$f" ] || falha "falta $f"; done
head -c 22 "$PASTA/$NOME.dump.age" | grep -q '^age-encryption.org/v1' || falha "o arquivo não está criptografado; não envio"

rc() { executar rclone --config "" --retries 5 --low-level-retries 10 --stats 0 "$@"; }
data_de() { echo "$1" | sed -E 's/^orsaobra-([0-9]{4}-[0-9]{2}-[0-9]{2}).*/\1/'; }
listar() { # backups de uma subpasta, do mais novo ao mais antigo
  local saida
  saida=$(rclone --config "" lsf --files-only "$REMOTO$1/" 2>&1) || { echo "$saida" | filtrar >&2; return 1; }
  echo "$saida" | grep -E "$PADRAO_BACKUP" | sort -r || true
}

# 1. envio e conferência (tamanho + hash MD5 calculado pelo Drive)
log "enviando ao Drive…"
for s in diario semanal mensal; do rc mkdir "$REMOTO$s" || falha "não criou a pasta $s/ no Drive"; done
for f in "${ARQUIVOS[@]}"; do rc copyto "$PASTA/$f" "${REMOTO}diario/$f" || falha "envio de $f falhou"; done
filtro=$(mktemp); printf '%s\n' "${ARQUIVOS[@]}" > "$filtro"
rc check "$PASTA" "${REMOTO}diario" --one-way --files-from "$filtro" || falha "os arquivos no Drive não conferem com os locais"
log "enviado e conferido: diario/$NOME.dump.age ($(du -h "$PASTA/$NOME.dump.age" | cut -f1))"

copiar_para() { # cópia dentro do próprio Drive
  for f in "${ARQUIVOS[@]}"; do rc copyto "${REMOTO}diario/$f" "${REMOTO}$1/$f" || falha "cópia para $1 falhou"; done
  log "cópia em $1/"
}

# 2. semanal: se o semanal mais novo tem 7 dias ou mais (ou não há nenhum)
hoje=$(data_de "$NOME")
ultimo_semanal=$(listar semanal | head -1) || falha "não listou semanal/"
if [ -z "$ultimo_semanal" ] || (( ( $(date -ud "$hoje" +%s) - $(date -ud "$(data_de "$ultimo_semanal")" +%s) ) / 86400 >= 7 )); then
  copiar_para semanal
fi
# 3. mensal: se ainda não há backup deste mês
if ! listar mensal | grep -q "^orsaobra-${hoje:0:7}-"; then copiar_para mensal; fi

# 4. retenção
podar() {
  local sub=$1 manter=$2 todos lista n
  todos=$(rclone --config "" lsf --files-only "$REMOTO$sub/" 2>&1) || falha "não listou $sub/: $(echo "$todos" | filtrar)"
  lista=$(printf '%s\n' "$todos" | grep -E "$PADRAO_BACKUP" | sort -r || true)
  n=$(printf '%s' "$lista" | grep -c . || true)
  if (( n <= manter )); then log "$sub/: $n backups (limite $manter)"; return 0; fi
  for velho in $(printf '%s\n' "$lista" | tail -n +$((manter + 1))); do
    [ "$velho" != "$NOME.dump.age" ] || continue
    rc deletefile "${REMOTO}$sub/$velho" || falha "não apagou $sub/$velho"
    for f in "$velho.sha256" "${velho%.dump.age}.contagens.txt"; do
      if printf '%s\n' "$todos" | grep -qxF "$f"; then rc deletefile "${REMOTO}$sub/$f" || falha "não apagou $sub/$f"; fi
    done
    log "$sub/: removido $velho"
  done
  log "$sub/: mantidos os $manter mais recentes"
}
podar diario "$MANTER_DIARIOS"
podar semanal "$MANTER_SEMANAIS"
podar mensal "$MANTER_MENSAIS"
