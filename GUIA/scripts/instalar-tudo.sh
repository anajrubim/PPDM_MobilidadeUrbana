#!/usr/bin/env bash
# Prepara o projeto do zero: confere Node e banco, instala as dependências, cria o .env e os dados de demonstração.
# Uso: ./GUIA/scripts/instalar-tudo.sh               (banco no Docker)
#      ./GUIA/scripts/instalar-tudo.sh --sem-docker  (PostgreSQL já instalado no Mint, porta 5432)
# Não apaga nada seu e não usa sudo.
set -euo pipefail
# shellcheck source=_comum.sh
source "$(dirname "${BASH_SOURCE[0]}")/_comum.sh"
entrar_na_raiz

SEM_DOCKER=0
for a in "$@"; do
  case "$a" in
    --sem-docker) SEM_DOCKER=1 ;;
    -h | --ajuda)
      sed -n '2,6p' "$0"
      exit 0
      ;;
    *) falhar "Opção desconhecida: $a (use --sem-docker ou --ajuda)" ;;
  esac
done

passo "Conferindo o Node.js"
checar_node
tem npm || falhar "npm não encontrado (ele vem junto com o Node)."

passo "Conferindo o banco de dados"
if [ "$SEM_DOCKER" -eq 0 ]; then
  tem docker || falhar "Docker não encontrado. Instale-o (INSTALAR-LINUX-MINT.md, seção 2.3) ou rode com --sem-docker."
  docker info >/dev/null 2>&1 || falhar "O Docker está instalado mas sem acesso. Rode: sudo systemctl start docker. Se der 'permission denied': sudo usermod -aG docker \$USER (depois saia e entre de novo na sessão)."
  ok "Docker disponível"
else
  banco_responde 5432 || falhar "Não achei um PostgreSQL na porta 5432. Instale e crie o usuário e os bancos (INSTALAR-LINUX-MINT.md, seção 2.3, opção B)."
  ok "PostgreSQL respondendo na porta 5432"
fi

passo "Instalando as dependências (alguns minutos na primeira vez)"
npm run setup

if [ "$SEM_DOCKER" -eq 1 ]; then
  passo "Apontando o projeto para o PostgreSQL do Mint (porta 5432)"
  if grep -q 'localhost:5434' backend/.env; then
    cp backend/.env backend/.env.bak-5434
    sed -i 's/localhost:5434/localhost:5432/g' backend/.env
    ok "backend/.env ajustado (cópia do original em backend/.env.bak-5434)"
  else
    ok "backend/.env já está certo"
  fi
else
  passo "Subindo o PostgreSQL no Docker"
  npm run db:up
fi

passo "Criando as tabelas e os dados de demonstração"
npm run seed

passo "Pronto"
PROXIMO="./GUIA/scripts/iniciar.sh"
if [ "$SEM_DOCKER" -eq 1 ]; then PROXIMO="$PROXIMO --sem-docker"; fi
echo "  Passageira:  marina@email.com / Senha@123"
echo "  Admin:       admin@mobilidade.gov.br / Admin@123   (2FA: npm --prefix backend run totp)"
echo
echo "  Próximo passo:  $PROXIMO"
