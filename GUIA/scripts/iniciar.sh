#!/usr/bin/env bash
# Sobe o banco (se for o do Docker), a API (porta 3333) e o app no navegador (porta 8081).
# Uso: ./GUIA/scripts/iniciar.sh                (navegador)
#      ./GUIA/scripts/iniciar.sh --mobile       (QR Code para o Expo Go)
#      ./GUIA/scripts/iniciar.sh --sem-docker   (PostgreSQL do Mint)
# Para parar: Ctrl+C neste terminal ou ./GUIA/scripts/parar.sh
set -euo pipefail
# shellcheck source=_comum.sh
source "$(dirname "${BASH_SOURCE[0]}")/_comum.sh"
entrar_na_raiz

SEM_DOCKER=0
EXTRA=()
for a in "$@"; do
  case "$a" in
    --sem-docker) SEM_DOCKER=1 ;;
    --mobile) EXTRA=(--mobile) ;;
    -h | --ajuda)
      sed -n '2,7p' "$0"
      exit 0
      ;;
    *) falhar "Opção desconhecida: $a" ;;
  esac
done

passo "Conferindo"
checar_node
{ [ -d backend/node_modules ] && [ -d mobile/node_modules ] && [ -f backend/.env ]; } || falhar "O projeto ainda não foi preparado. Rode antes: ./GUIA/scripts/instalar-tudo.sh"
if porta_em_uso 3333; then falhar "A porta 3333 já está em uso (a API já está rodando?). Rode ./GUIA/scripts/parar.sh e tente de novo."; fi
if porta_em_uso 8081; then falhar "A porta 8081 já está em uso (o app já está rodando?). Rode ./GUIA/scripts/parar.sh e tente de novo."; fi

if [ "$SEM_DOCKER" -eq 0 ]; then
  passo "Banco de dados (Docker)"
  npm run db:up
else
  banco_responde 5432 || falhar "PostgreSQL não responde na porta 5432: sudo systemctl start postgresql"
  ok "PostgreSQL respondendo"
fi

passo "Subindo API e app (Ctrl+C para parar)"
echo "  App:    http://localhost:8081      Painel: http://localhost:8081/admin"
echo "  API:    http://localhost:3333/api/v1/health"
exec npm run dev -- "${EXTRA[@]}"
