# Espelhar o celular no notebook com o scrcpy (Linux Mint)

O **scrcpy** mostra a tela do celular Android numa janela do notebook, em tempo real, e deixa você usar o app com o
mouse e o teclado. Funciona por cabo USB, sem instalar nada no celular. É a forma mais simples de **apresentar o app
rodando no celular** num projetor ou numa chamada de vídeo.

Atalho: `./GUIA/scripts/espelhar-celular.sh` faz os passos 3 e 4 por você.

---

## 1. Instalar o scrcpy no Linux Mint

**Jeito simples (repositório do Mint):**

```bash
sudo apt update
sudo apt install -y scrcpy adb
scrcpy --version
```

O Mint 22 traz o scrcpy 1.25. Ele funciona, mas pode não espelhar celulares muito novos (Android 14 ou 15) ou
mostrar tela preta. Se isso acontecer, use o jeito atualizado abaixo.

**Jeito atualizado (versão mais nova, direto do GitHub):**

```bash
sudo apt install -y ffmpeg libsdl2-2.0-0 adb wget gcc git pkg-config meson ninja-build libsdl2-dev \
  libavcodec-dev libavdevice-dev libavformat-dev libavutil-dev libswresample-dev libusb-1.0-0 libusb-1.0-0-dev
cd ~
git clone https://github.com/Genymobile/scrcpy
cd scrcpy
./install_release.sh
scrcpy --version
```

O `install_release.sh` baixa o servidor pronto e compila o programa; pede a senha do `sudo` só no final, para
instalar. Para atualizar depois: `cd ~/scrcpy && git pull && ./install_release.sh`.

Se preferir não compilar, baixe o pacote do Linux na página de releases do projeto
(github.com/Genymobile/scrcpy/releases), extraia e rode `./scrcpy` de dentro da pasta extraída.

---

## 2. Ligar a depuração USB no celular

1. **Configurações → Sobre o telefone**. Toque **7 vezes** em **"Número da versão"** (em Xiaomi/POCO: "Versão do
   MIUI" ou "Versão do HyperOS"). Aparece "Agora você é um desenvolvedor".
2. Volte e abra **Configurações → Sistema → Opções do desenvolvedor** (em Xiaomi/POCO: **Configurações adicionais →
   Opções do desenvolvedor**).
3. Ative **Depuração USB**.
4. Xiaomi/POCO: ative também **"Instalar via USB"** e **"Depuração USB (configurações de segurança)"**, que permite o
   controle com o mouse e o teclado. Essas duas opções podem pedir login na conta Mi.
5. Conecte o cabo USB ao notebook, destrave o celular e, na janela **"Permitir depuração USB?"**, marque
   **"Sempre permitir neste computador"** e toque em **Permitir**.
6. No notebook, confira:

   ```bash
   adb devices
   ```

   Deve aparecer uma linha com o número de série e a palavra **`device`**.

---

## 3. Espelhar

```bash
scrcpy
```

Uma janela com a tela do celular abre. Clique, role e digite normalmente. Feche a janela (ou `Ctrl+C` no terminal)
para encerrar.

Para este projeto, ligue também a porta da API (se o app for falar com a API do notebook pelo cabo):

```bash
adb reverse tcp:3333 tcp:3333
```

## 4. Comandos úteis

| Objetivo                                     | Comando                                                                                               |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Tela cheia                                   | `scrcpy --fullscreen` (ou `-f`; dentro, `Ctrl+F`)                                                     |
| Manter o celular acordado                    | `scrcpy --stay-awake` (ou `-w`)                                                                       |
| Apagar a tela do celular (economiza bateria) | `scrcpy --turn-screen-off` (ou `-S`) — a janela segue                                                 |
| Limitar a resolução (mais fluido)            | `scrcpy --max-size 1024` (ou `-m 1024`)                                                               |
| Limitar a taxa de bits                       | `scrcpy --video-bit-rate 4M` (no 1.25: `--bit-rate 4M`)                                               |
| Gravar a tela em vídeo                       | `scrcpy --record apresentacao.mp4` (ou `-r`)                                                          |
| Gravar sem abrir a janela                    | `scrcpy --no-display --record apresentacao.mp4` (1.25: `--no-display`; v2 em diante: `--no-playback`) |
| Apresentação completa                        | `scrcpy -f -w -m 1280 --window-title "Mobilidade Urbana"`                                             |
| Vários celulares                             | `scrcpy --serial NUMERO_DE_SERIE` (veja `adb devices`)                                                |
| Colar texto do notebook no celular           | `Ctrl+V` com a janela em foco                                                                         |
| Botão Início / Voltar / Recentes             | `Ctrl+H` / `Ctrl+B` / `Ctrl+S`                                                                        |
| Tirar print                                  | `adb exec-out screencap -p > print.png`                                                               |

Sem som: o scrcpy 1.25 não espelha o áudio; da versão 2 em diante ele traz o som do celular para o notebook
(`--no-audio` desliga).

## 5. Pelo Wi-Fi, sem cabo (opcional)

O cabo é mais estável. Se for preciso usar Wi-Fi (celular e notebook na mesma rede):

```bash
adb tcpip 5555                 # com o cabo ligado, uma vez
adb shell ip route | awk '{print $NF}' | tail -1     # mostra o IP do celular (ou veja em Configurações → Wi-Fi)
adb connect IP_DO_CELULAR:5555
# tire o cabo
scrcpy
```

No Android 11 ou mais novo também dá para parear em **Opções do desenvolvedor → Depuração sem fio**
(`adb pair IP:PORTA` e depois `adb connect IP:PORTA`). Com Wi-Fi, o `adb reverse` não funciona bem: compile o APK com
o IP do notebook (`npm run android:apk -- --lan`).

## 6. Problemas comuns

| Sintoma                                                        | O que fazer                                                                                                                                                                                                                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adb devices` mostra **`unauthorized`**                        | destrave o celular e aceite "Permitir depuração USB?". Se a janela não aparece: **Opções do desenvolvedor → Revogar autorizações de depuração USB**, desconecte, reconecte e aceite de novo. No notebook: `adb kill-server && adb start-server` |
| `adb devices` vem **vazio**                                    | cabo só de carga (troque por um cabo de dados), porta USB com problema, ou a depuração USB está desligada. No celular, ao ligar o cabo, escolha **"Transferência de arquivos"** em vez de "Somente carregar"                                    |
| `adb devices` mostra **`offline`**                             | `adb kill-server && adb start-server`; desligue e ligue a depuração USB; troque o cabo                                                                                                                                                          |
| `no permissions` / `insufficient permissions for device`       | `sudo apt install -y adb` (traz as regras udev), reconecte o cabo e rode `adb kill-server && adb start-server`                                                                                                                                  |
| Janela abre **preta**                                          | atualize o scrcpy (seção 1, jeito atualizado); destrave o celular; tente `scrcpy --max-size 1024`                                                                                                                                               |
| `ERROR: Could not find any ADB device`                         | o celular não aparece em `adb devices`: resolva primeiro o item correspondente acima                                                                                                                                                            |
| **Mouse e teclado não controlam** o celular (Xiaomi/POCO)      | ative **"Depuração USB (configurações de segurança)"** (seção 2, passo 4)                                                                                                                                                                       |
| Imagem **travando** ou atrasada                                | use um cabo USB 3 curto e direto na porta do notebook (sem hub); `scrcpy -m 1024 --video-bit-rate 4M`                                                                                                                                           |
| O celular **bloqueia a tela** durante a apresentação           | `scrcpy --stay-awake` e, em Opções do desenvolvedor, ative **"Permanecer ativo"** (com o cabo ligado)                                                                                                                                           |
| O app mostra **"Sem conexão com o servidor"**                  | a API do notebook precisa estar rodando e o `adb reverse tcp:3333 tcp:3333` precisa estar ligado (refaça depois de reconectar o cabo)                                                                                                           |
| Aparece **"INSTALL_FAILED_USER_RESTRICTED"** ao instalar o APK | ative **"Instalar via USB"** e aceite o pedido que surge no celular                                                                                                                                                                             |

Documentação oficial do scrcpy: github.com/Genymobile/scrcpy
