#!/usr/bin/env bash
# Envia o aviso de falha por e-mail (Resend, o mesmo serviço do sistema).
# Uso: avisar-falha.sh "<assunto>" "<texto>"
# Variáveis: RESEND_API_KEY, BACKUP_EMAIL_ALERTA, BACKUP_EMAIL_REMETENTE e as
# do GitHub Actions (GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID).
source "$(dirname "$0")/comum.sh"

ASSUNTO=$1
TEXTO=$2
LINK="${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-}/actions/runs/${GITHUB_RUN_ID:-}"
if [ -z "${RESEND_API_KEY:-}" ] || [ -z "${BACKUP_EMAIL_ALERTA:-}" ] || [ -z "${BACKUP_EMAIL_REMETENTE:-}" ]; then
  echo "::error::Aviso por e-mail não configurado (RESEND_API_KEY, BACKUP_EMAIL_ALERTA, BACKUP_EMAIL_REMETENTE). A falha aparece só no GitHub."
  exit 1
fi

corpo=$(jq -n --arg de "$BACKUP_EMAIL_REMETENTE" --arg para "$BACKUP_EMAIL_ALERTA" --arg assunto "$ASSUNTO" \
  --arg texto "$TEXTO"$'\n\n'"Detalhes da execução: $LINK"$'\n\n'"Veja docs/BACKUP.md, seção \"Backup automático diário\"." \
  '{from: $de, to: [$para], subject: $assunto, text: $texto}')
codigo=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 30 --retry 3 \
  -H "Authorization: Bearer $RESEND_API_KEY" -H "Content-Type: application/json" \
  -d "$corpo" https://api.resend.com/emails) || codigo=000
if [[ "$codigo" == 2* ]]; then log "aviso de falha enviado por e-mail"; else echo "::error::O envio do aviso por e-mail falhou (HTTP $codigo)."; exit 1; fi
