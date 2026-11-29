#!/usr/bin/env bash
# Espelha a tela do celular (por USB) numa janela do notebook, com o scrcpy.
# Uso: ./GUIA/scripts/espelhar-celular.sh [opções do scrcpy]
#   ex.: ./GUIA/scripts/espelhar-celular.sh --fullscreen
#        ./GUIA/scripts/espelhar-celular.sh --record apresentacao.mp4
# Por padrão: mantém o celular acordado (--stay-awake), limita a resolução a 1280 (--max-size) e liga o adb reverse.
set -euo pipefail
# shellcheck source=_comum.sh
source "$(dirname "${BASH_SOURCE[0]}")/_comum.sh"

tem scrcpy || falhar "scrcpy não instalado. Veja GUIA/SCRCPY.md (seção 1): sudo apt install -y scrcpy"
tem adb || falhar "adb não instalado: sudo apt install -y adb"
adb start-server >/dev/null 2>&1 || true
SERIAL="$(serial_do_celular || true)"
if [ -z "$SERIAL" ]; then
  if celular_nao_autorizado; then falhar "O celular está 'unauthorized': destrave e aceite a janela de depuração USB."; fi
  falhar "Nenhum celular conectado por USB. Ligue a Depuração USB e use um cabo de dados (GUIA/SCRCPY.md, seção 2)."
fi
ok "Celular: $(adb -s "$SERIAL" shell getprop ro.product.model | tr -d '\r')"
if adb -s "$SERIAL" reverse tcp:3333 tcp:3333 >/dev/null 2>&1; then ok "adb reverse da API ligado (localhost:3333)"; fi
echo "  Dicas: Ctrl+F alterna tela cheia · Ctrl+H = botão Início · Ctrl+B = Voltar · feche a janela para encerrar"
exec scrcpy --serial "$SERIAL" --stay-awake --max-size 1280 --window-title "Mobilidade Urbana - celular" "$@"
