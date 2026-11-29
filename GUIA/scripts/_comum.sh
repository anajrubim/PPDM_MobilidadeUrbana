#!/usr/bin/env bash
# Funções comuns dos scripts do GUIA. Não rode este arquivo direto.
# Tudo aqui só LÊ ou cria arquivos do próprio projeto; nada do usuário é apagado.

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)" # pasta Sprint03 (onde está o package.json)

if [ -t 1 ]; then
  VERDE=$'\033[32m'
  AMARELO=$'\033[33m'
  VERMELHO=$'\033[31m'
  NEGRITO=$'\033[1m'
  ZERO=$'\033[0m'
else
  VERDE=""
  AMARELO=""
  VERMELHO=""
  NEGRITO=""
  ZERO=""
fi
passo() { printf '\n%s▶ %s%s\n' "$NEGRITO" "$*" "$ZERO"; }
ok() { printf '  %s✔%s %s\n' "$VERDE" "$ZERO" "$*"; }
aviso() { printf '  %s!%s %s\n' "$AMARELO" "$ZERO" "$*"; }
erro() { printf '  %s✘ %s%s\n' "$VERMELHO" "$*" "$ZERO" >&2; }
falhar() {
  erro "$*"
  exit 1
}
tem() { command -v "$1" >/dev/null 2>&1; }

entrar_na_raiz() {
  [ -f "$RAIZ/package.json" ] || falhar "Não achei o package.json em $RAIZ. Rode os scripts de dentro da pasta do projeto (Sprint03)."
  cd "$RAIZ"
}

# Confere o Node (precisa de 20.19 ou mais novo; o recomendado é o 22).
checar_node() {
  tem node || falhar "Node.js não encontrado. Instale o Node 22 (veja GUIA/INSTALAR-LINUX-MINT.md, seção 2.2)."
  local v maior menor
  v="$(node -v | sed 's/^v//')"
  maior="${v%%.*}"
  menor="$(echo "$v" | cut -d. -f2)"
  if [ "$maior" -lt 20 ] || { [ "$maior" -eq 20 ] && [ "$menor" -lt 19 ]; }; then
    falhar "Node $v é antigo. Instale o Node 22 (GUIA/INSTALAR-LINUX-MINT.md, seção 2.2)."
  fi
  if [ "$maior" -eq 22 ]; then ok "Node $v"; else aviso "Node $v (o recomendado é o 22; funciona, mas pode avisar EBADENGINE)"; fi
}

# Algo responde em localhost:PORTA? (não precisa de psql nem de nc)
porta_em_uso() { (exec 3<>"/dev/tcp/127.0.0.1/$1") >/dev/null 2>&1; }
banco_responde() { porta_em_uso "${1:-5434}"; }

# Devolve (por echo) o serial do primeiro celular de verdade (não emulador).
serial_do_celular() {
  tem adb || return 1
  adb devices | awk 'NR>1 && $2=="device" && $1 !~ /^emulator-/ {print $1; exit}'
}
celular_nao_autorizado() { tem adb && adb devices | awk 'NR>1 && $2=="unauthorized"{f=1} END{exit !f}'; }
