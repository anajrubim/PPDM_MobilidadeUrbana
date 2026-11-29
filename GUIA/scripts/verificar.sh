#!/usr/bin/env bash
# Confere o ambiente e mostra o que está pronto e o que falta. Só lê; não altera nada.
# Uso: ./GUIA/scripts/verificar.sh
set -uo pipefail
# shellcheck source=_comum.sh
source "$(dirname "${BASH_SOURCE[0]}")/_comum.sh"
entrar_na_raiz
falhas=0
conferir() {
  local nome="$1"
  shift
  if "$@" >/dev/null 2>&1; then ok "$nome"; else
    erro "$nome"
    falhas=$((falhas + 1))
  fi
}

passo "Programas"
if tem node; then ok "Node $(node -v)"; else
  erro "Node não instalado"
  falhas=$((falhas + 1))
fi
if tem npm; then ok "npm $(npm -v)"; else
  erro "npm não instalado"
  falhas=$((falhas + 1))
fi
if tem docker; then ok "Docker instalado"; else aviso "Docker não instalado (tudo bem se usar o PostgreSQL do Mint)"; fi
if tem adb; then ok "adb instalado"; else aviso "adb não instalado (só é preciso para o celular): sudo apt install adb"; fi
if tem scrcpy; then ok "scrcpy instalado"; else aviso "scrcpy não instalado (só para espelhar o celular, veja GUIA/SCRCPY.md)"; fi

passo "Projeto"
conferir "dependências do backend (backend/node_modules)" test -d backend/node_modules
conferir "dependências do app (mobile/node_modules)" test -d mobile/node_modules
conferir "configuração (backend/.env)" test -f backend/.env
if [ -f apk/mobilidade-urbana-1.0.0.apk ]; then
  ok "APK pronto: apk/mobilidade-urbana-1.0.0.apk ($(du -h apk/mobilidade-urbana-1.0.0.apk | cut -f1))"
else
  aviso "APK não encontrado em apk/"
fi

passo "Banco e serviços"
if banco_responde 5434; then
  ok "PostgreSQL na porta 5434 (Docker)"
elif banco_responde 5432; then
  ok "PostgreSQL na porta 5432 (instalado no Mint)"
else
  erro "nenhum PostgreSQL respondendo (5434 ou 5432)"
  falhas=$((falhas + 1))
fi
if tem curl && curl -fsS -m 3 http://localhost:3333/api/v1/health >/dev/null 2>&1; then
  ok "API no ar: http://localhost:3333"
else
  aviso "API fora do ar (suba com ./GUIA/scripts/iniciar.sh)"
fi
if porta_em_uso 8081; then ok "App no ar: http://localhost:8081"; else aviso "App fora do ar (porta 8081)"; fi

passo "Celular"
if tem adb; then
  SERIAL="$(serial_do_celular || true)"
  if [ -n "$SERIAL" ]; then
    ok "Celular conectado: $(adb -s "$SERIAL" shell getprop ro.product.model 2>/dev/null | tr -d '\r') (Android $(adb -s "$SERIAL" shell getprop ro.build.version.release 2>/dev/null | tr -d '\r'))"
    if adb -s "$SERIAL" shell pm list packages 2>/dev/null | grep -q app.mobilidade.urbana; then
      ok "App instalado no celular"
    else
      aviso "App ainda não instalado (rode ./GUIA/scripts/instalar-apk.sh)"
    fi
  elif celular_nao_autorizado; then
    erro "Celular 'unauthorized': destrave e aceite a janela de depuração USB"
    falhas=$((falhas + 1))
  else
    aviso "Nenhum celular conectado por USB"
  fi
fi

echo
if [ "$falhas" -eq 0 ]; then
  ok "Tudo certo nos itens obrigatórios."
else
  erro "$falhas item(ns) obrigatório(s) com problema (veja acima e GUIA/INSTALAR-LINUX-MINT.md, seção 10)."
  exit 1
fi
