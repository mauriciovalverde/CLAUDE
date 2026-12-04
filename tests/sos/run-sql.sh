#!/usr/bin/env bash
# Roda a migração SOS e os testes do banco num Postgres 16 local com o esqueleto do Supabase.
# Uso: PGHOST=/var/tmp/pgsos PGPORT=54329 tests/sos/run-sql.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -U ${PGUSER:-postgres} -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists sos_teste" -c "create database sos_teste" >/dev/null
$P -d sos_teste -f tests/sos/stub-supabase.sql >/dev/null 2>&1
$P -d sos_teste -f docs/sql/sos-invasao-terra.sql >/dev/null 2>&1
$P -d sos_teste -f docs/sql/sos-invasao-terra.sql >/dev/null 2>&1   # idempotente
$P -d sos_teste -f docs/sql/sos-dados-teste.sql >/dev/null 2>&1
saida=$($P -d sos_teste -f docs/sql/sos-testes.sql 2>&1 || true)
echo "$saida" | grep -o 'RESULTADO.*' || { echo "$saida"; exit 1; }
echo "$saida" | grep -q 'RESULTADO SOS: 50 de 50 OK$'
