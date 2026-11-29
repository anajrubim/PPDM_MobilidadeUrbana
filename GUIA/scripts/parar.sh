#!/usr/bin/env bash
# Para a API (3333) e o app (8081) que ESTE projeto subiu. Não encerra nenhum outro programa seu.
# O banco do Docker continua ligado; para desligá-lo também: ./GUIA/scripts/parar.sh --banco
set -euo pipefail
# shellcheck source=_comum.sh
source "$(dirname "${BASH_SOURCE[0]}")/_comum.sh"
entrar_na_raiz

PARAR_BANCO=0
for a in "$@"; do
  case "$a" in
    --banco) PARAR_BANCO=1 ;;
    -h | --ajuda)
      sed -n '2,4p' "$0"
      exit 0
      ;;
    *) falhar "Opção desconhecida: $a" ;;
  esac
done

passo "Parando API e app"
parou=0
for porta in 3333 3443 8081; do
  # só encerra processo cujo diretório de trabalho está dentro desta pasta de projeto
  for pid in $(ss -ltnpH "sport = :$porta" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
    cwd="$(readlink -f "/proc/$pid/cwd" 2>/dev/null || true)"
    case "$cwd" in
      "$RAIZ" | "$RAIZ"/*)
        if kill "$pid" 2>/dev/null; then
          ok "porta $porta: processo $pid encerrado"
          parou=1
        fi
        ;;
      "") ;;
      *) aviso "porta $porta é usada por outro programa (pid $pid, em $cwd): deixei como está" ;;
    esac
  done
done
if [ "$parou" -eq 0 ]; then ok "Nada do projeto estava rodando nessas portas"; fi

if [ "$PARAR_BANCO" -eq 1 ]; then
  passo "Parando o banco do Docker"
  if tem docker; then npm run db:down; else aviso "Docker não encontrado; nada a fazer"; fi
fi

if tem adb; then
  SERIAL="$(serial_do_celular || true)"
  if [ -n "$SERIAL" ] && adb -s "$SERIAL" reverse --remove tcp:3333 >/dev/null 2>&1; then
    ok "adb reverse da porta 3333 removido do celular"
  fi
fi
