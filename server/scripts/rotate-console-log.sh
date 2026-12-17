#!/usr/bin/env bash
# Roda NA HOSTINGER. Gira o console.log do app (stdout do Node, aberto em
# O_APPEND pelo lsnode -- por isso copiar e zerar e seguro, sem reiniciar).
# Guarda copia compactada em logs-archive/ por 365 dias: e o unico registro
# de acessos (IP, URL, status) que temos para investigar tentativas de invasao.
# Uso: rotate-console-log.sh [limite_MB]   (padrao 150)
set -euo pipefail
APP_DIR="$HOME/domains/acessanet.com.br/hbuilds/current/nodejs"
ARCHIVE_DIR="$HOME/domains/acessanet.com.br/logs-archive"
LIMIT_MB="${1:-150}"
LOG="$APP_DIR/console.log"
[ -f "$LOG" ] || exit 0
size_mb=$(( $(stat -c %s "$LOG") / 1024 / 1024 ))
if [ "$size_mb" -lt "$LIMIT_MB" ]; then
  echo "console.log com ${size_mb} MB (< ${LIMIT_MB} MB): nada a fazer"
  exit 0
fi
mkdir -p "$ARCHIVE_DIR"
out="$ARCHIVE_DIR/console-$(date +%Y%m%d-%H%M%S).log.gz"
nice -n 19 gzip -c "$LOG" > "$out.tmp"
mv "$out.tmp" "$out"
: > "$LOG"
find "$ARCHIVE_DIR" -name 'console-*.log.gz' -mtime +365 -delete
echo "console.log (${size_mb} MB) arquivado em $out ($(du -h "$out" | cut -f1)) e zerado"
