#!/usr/bin/env bash
# Instala o APK no celular conectado por USB, abre o app e liga o adb reverse (celular -> API do notebook).
# Uso: ./GUIA/scripts/instalar-apk.sh [caminho-do-apk]    (padrão: apk/mobilidade-urbana-1.0.0.apk)
# Requer: adb, depuração USB ligada no celular e a API rodando (./GUIA/scripts/iniciar.sh).
set -euo pipefail
# shellcheck source=_comum.sh
source "$(dirname "${BASH_SOURCE[0]}")/_comum.sh"
entrar_na_raiz

APK="${1:-apk/mobilidade-urbana-1.0.0.apk}"
PACOTE="app.mobilidade.urbana"

passo "Conferindo"
[ -f "$APK" ] || falhar "APK não encontrado: $APK"
tem adb || falhar "adb não instalado. Rode: sudo apt install -y adb"
adb start-server >/dev/null 2>&1 || true
SERIAL="$(serial_do_celular || true)"
if [ -z "$SERIAL" ]; then
  if celular_nao_autorizado; then
    falhar "O celular aparece como 'unauthorized'. Destrave a tela e aceite 'Permitir depuração USB?'. Se não aparecer: adb kill-server && adb start-server."
  fi
  falhar "Nenhum celular encontrado. Ligue a Depuração USB, use um cabo de dados e destrave a tela (veja GUIA/SCRCPY.md, seção 2)."
fi
export ANDROID_SERIAL="$SERIAL"
ok "Celular: $(adb shell getprop ro.product.model | tr -d '\r') (Android $(adb shell getprop ro.build.version.release | tr -d '\r'))"
if curl -fsS -m 3 http://localhost:3333/api/v1/health >/dev/null 2>&1; then
  ok "API no ar em localhost:3333"
else
  aviso "A API não está no ar. Em outro terminal: ./GUIA/scripts/iniciar.sh"
fi

passo "Instalando o APK ($(du -h "$APK" | cut -f1)). Olhe a tela do celular: pode pedir confirmação."
if ! saida="$(adb install -r "$APK" 2>&1)"; then
  echo "$saida"
  case "$saida" in
    *VERSION_DOWNGRADE*) aviso "Já há uma versão mais nova instalada. Para trocar: adb uninstall $PACOTE (apaga os dados do app no celular) e rode este script de novo." ;;
    *USER_RESTRICTED*) aviso "Ative 'Instalar via USB' nas Opções do desenvolvedor (Xiaomi/POCO) e responda ao pedido na tela do celular; depois rode de novo." ;;
    *INSUFFICIENT_STORAGE*) aviso "Falta espaço no celular." ;;
  esac
  exit 1
fi
echo "$saida" | tail -1
ok "APK instalado"

passo "Ligando a porta da API pelo cabo (adb reverse)"
adb reverse tcp:3333 tcp:3333 >/dev/null
ok "localhost:3333 do celular -> API do notebook (refaça se desconectar o cabo)"

passo "Abrindo o app"
if adb shell monkey -p "$PACOTE" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; then
  ok "App aberto"
else
  aviso "Abra o app 'Mobilidade Urbana' manualmente"
fi
echo "  Entre com marina@email.com / Senha@123"
