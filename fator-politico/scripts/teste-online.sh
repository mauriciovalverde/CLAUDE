#!/usr/bin/env bash
# Ambiente de teste no GitHub Codespaces: preparar (uma vez), ligar (a cada início), acesso (mostra o login).
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
preparar)
  if [ -n "${CODESPACE_NAME:-}" ]; then url="https://$CODESPACE_NAME-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"; else url=http://localhost:3000; fi
  mkdir -p dados/midia
  if [ ! -f .env ]; then
    cat > .env <<F
DATABASE_URL=${DATABASE_URL:-postgres://fator:teste@banco:5432/fator}
APP_CHAVE=$(openssl rand -base64 32)
SITE_URL=$url
DIR_MIDIA=$PWD/dados/midia
ORIGEM_EXTRA=http://localhost:3000
F
  fi
  npm ci
  npm run migrar
  npm run semear
  ORIGEM_EXTRA=http://localhost:3000 SITE_URL=$url npm run build
  [ -f dados/acesso.txt ] || { npm run -s criar-proprietario -- teste@fatorpolitico.com.br "Pessoa de Teste" > dados/acesso.tmp && mv dados/acesso.tmp dados/acesso.txt; }
  ;;
ligar)
  set -a; . ./.env; set +a
  curl -fs -o /dev/null http://localhost:3000/robots.txt && exit 0
  HOSTNAME=0.0.0.0 PORT=3000 setsid nohup node .next/standalone/server.js > dados/site.log 2>&1 < /dev/null &
  setsid nohup node dist/index.js > dados/worker.log 2>&1 < /dev/null &
  for _ in $(seq 30); do curl -fs -o /dev/null http://localhost:3000/robots.txt && exit 0; sleep 1; done
  echo "O site não respondeu. Veja dados/site.log"; exit 1
  ;;
acesso)
  . ./.env
  printf '\nPortal:  %s/\nPainel:  %s/entrar/\n\n' "$SITE_URL" "$SITE_URL"; cat dados/acesso.txt
  ;;
*) echo "Uso: scripts/teste-online.sh preparar | ligar | acesso"; exit 1 ;;
esac
