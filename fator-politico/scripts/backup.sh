#!/usr/bin/env bash
# Backup do banco e das imagens. Uso: scripts/backup.sh [pasta]
# Precisa de DATABASE_URL (ou .env). DIAS_BACKUP define quantos dias guardar (padrão 14).
set -euo pipefail
cd "$(dirname "$0")/.."
ler() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -1 | tr -d '"' || true; }
DATABASE_URL="${DATABASE_URL:-$(ler DATABASE_URL)}"; DIR_MIDIA="${DIR_MIDIA:-$(ler DIR_MIDIA)}"
destino="${1:-backups}"; quando="$(date -u +%Y%m%d-%H%M%S)"; mkdir -p "$destino"; umask 077
base="$destino/fator-$quando"
pg_dump --format=custom --no-owner --no-privileges --file="$base.dump.parcial" "$DATABASE_URL"
pg_restore --list "$base.dump.parcial" > /dev/null   # confere se o arquivo abre
mv "$base.dump.parcial" "$base.dump"
if [ -n "${DIR_MIDIA:-}" ] && [ -d "$DIR_MIDIA" ]; then tar -czf "$base-midia.tar.gz" -C "$DIR_MIDIA" .; fi
(cd "$destino" && sha256sum "fator-$quando"* > "fator-$quando.sha256")
find "$destino" -maxdepth 1 -name 'fator-*' -mtime "+${DIAS_BACKUP:-14}" -delete
echo "Backup em $base.dump"
