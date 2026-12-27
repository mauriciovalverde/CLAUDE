#!/usr/bin/env bash
# Restaura um backup. Uso: scripts/restaurar.sh backups/fator-AAAAMMDD-HHMMSS.dump [--substituir]
# Sem --substituir só aceita banco vazio. Pare site e worker antes.
set -euo pipefail
arquivo="${1:?informe o arquivo .dump}"; : "${DATABASE_URL:?defina DATABASE_URL do banco que vai receber os dados}"
base="${arquivo%.dump}"; [ -f "$arquivo" ] || { echo "Arquivo não encontrado: $arquivo"; exit 1; }
if [ -f "$base.sha256" ]; then (cd "$(dirname "$base")" && sha256sum --check --quiet "$(basename "$base").sha256") || { echo "O arquivo foi alterado ou está corrompido"; exit 1; }; fi
n="$(psql "$DATABASE_URL" -Atc "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")"
if [ "$n" != 0 ] && [ "${2:-}" != "--substituir" ]; then echo "O banco de destino já tem $n tabelas. Repita com --substituir para trocar todo o conteúdo."; exit 1; fi
# Uma transação só: se algo falhar, o banco fica como estava.
{ echo "begin; drop schema if exists public cascade; create schema public;"; pg_restore --no-owner --no-privileges --file=- "$arquivo" | grep -vE '^(CREATE SCHEMA public;|SELECT pg_catalog.set_config\(.search_path)' | sed "1i set search_path = public;"; echo "commit;"; } | psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 > /dev/null
if [ -f "$base-midia.tar.gz" ] && [ -n "${DIR_MIDIA:-}" ]; then mkdir -p "$DIR_MIDIA"; tar -xzf "$base-midia.tar.gz" -C "$DIR_MIDIA"; echo "Imagens restauradas em $DIR_MIDIA"; fi
psql "$DATABASE_URL" -Atc "select 'Restaurado: '||(select count(*) from materias)||' matérias, '||(select count(*) from imagens)||' imagens, '||(select count(*) from usuarios)||' usuários'"
