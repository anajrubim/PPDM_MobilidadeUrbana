# Instalar o Mobilidade Urbana num notebook novo com Linux Mint (do zero)

Versão 1.0.0 (Sprint 3). Testado com a base do **Linux Mint 22 / Ubuntu 24.04**. Todos os comandos vão no **Terminal**
(menu → Terminal). Onde aparece `sudo`, o sistema pede a senha do seu usuário.

**Resumo em 5 linhas**

1. Instale Node.js 22, Git e (Docker **ou** PostgreSQL).
2. Descompacte o zip em `~/Mobilidade-Urbana`.
3. `cd ~/Mobilidade-Urbana/Sprint03 && ./GUIA/scripts/instalar-tudo.sh`
4. `./GUIA/scripts/iniciar.sh` e abra http://localhost:8081
5. Para o celular: `./GUIA/scripts/instalar-apk.sh` (cabo USB com depuração ligada).

> Os scripts de `GUIA/scripts/` fazem tudo isso por você, em português, sem apagar nada seu. Este documento explica o
> que cada passo faz, para você poder fazer à mão se preferir.

---

## 1. Antes de começar

| Item               | Mínimo                                                                    |
| ------------------ | ------------------------------------------------------------------------- |
| Espaço em disco    | 10 GB livres (3 GB só sem o Android Studio)                               |
| Memória            | 8 GB (4 GB funciona sem o emulador)                                       |
| Internet           | necessária na instalação e para os mapas (OpenStreetMap)                  |
| Celular (opcional) | Android 7.0 ou mais novo, cabo USB que **transfere dados** (não só carga) |

Conteúdo do zip (resumo): `Sprint03/` (o projeto), `Sprint03/apk/` (APK pronto), `Sprint03/GUIA/` (este guia, scripts,
roteiro e scrcpy).

## 2. Instalar os programas (uma vez)

### 2.1 Ferramentas básicas

```bash
sudo apt update
sudo apt install -y curl git unzip ca-certificates build-essential adb
```

### 2.2 Node.js 22

O Node do repositório do Mint é antigo. Use o pacote oficial do NodeSource:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v      # deve mostrar v22.x
```

Sem `sudo`? Use o [nvm](https://github.com/nvm-sh/nvm): `nvm install 22 && nvm use 22`.

### 2.3 Banco de dados: escolha **uma** das duas opções

**Opção A — Docker (a mais simples; o projeto já traz o `docker-compose.yml`):**

```bash
sudo apt install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
```

**Saia da sessão e entre de novo** (ou reinicie) para o grupo `docker` valer. Teste: `docker run --rm hello-world`.

**Opção B — PostgreSQL instalado no Mint (sem Docker):**

```bash
sudo apt install -y postgresql
sudo -u postgres psql -c "CREATE USER dmr WITH PASSWORD 'dmr' CREATEDB;"
sudo -u postgres psql -c "CREATE DATABASE dmr OWNER dmr;"
sudo -u postgres psql -c "CREATE DATABASE dmr_test OWNER dmr;"
```

O PostgreSQL do Mint usa a porta **5432**. O projeto espera a **5434**; o script `instalar-tudo.sh` ajusta o
`backend/.env` sozinho quando você escolhe esta opção (ou, à mão: `sed -i 's/localhost:5434/localhost:5432/g' backend/.env`).

## 3. Copiar o projeto

```bash
cd ~
mkdir -p Mobilidade-Urbana
unzip Mobilidade-Urbana-1.0.0-final.zip -d Mobilidade-Urbana
cd Mobilidade-Urbana/Sprint03
chmod +x *.sh GUIA/scripts/*.sh        # devolve a permissão de execução dos scripts
```

Se o zip veio com `node_modules` (não deveria), apague antes: `rm -rf node_modules backend/node_modules mobile/node_modules`.

## 4. Preparar o projeto

```bash
./GUIA/scripts/instalar-tudo.sh          # com Docker
./GUIA/scripts/instalar-tudo.sh --sem-docker    # com o PostgreSQL do Mint
```

O que ele faz: confere Node 22 e o banco, roda `npm run setup` (instala `backend/` e `mobile/`, cria `backend/.env` e o
certificado HTTPS local), sobe o banco (Docker) e roda `npm run seed` (tabelas, 10 linhas, 69 paradas e as contas de
demonstração). A primeira vez leva alguns minutos.

À mão: `npm run setup`, `npm run db:up` (Docker), `npm run seed`.

## 5. Subir a API e o app

```bash
./GUIA/scripts/iniciar.sh                # app no navegador
./GUIA/scripts/iniciar.sh --mobile       # QR Code para o Expo Go
./GUIA/scripts/parar.sh                  # para API e app (o banco continua)
```

Quando aparecer `Waiting on http://localhost:8081`, abra **http://localhost:8081** (Firefox ou Chrome).

| Endereço                            | O que é                                       |
| ----------------------------------- | --------------------------------------------- |
| http://localhost:8081               | o app (versão web)                            |
| http://localhost:8081/admin         | painel administrativo                         |
| http://localhost:3333/api/v1/health | confere se a API está no ar                   |
| http://localhost:3333/dev/emails    | e-mails de teste ("Esqueci minha senha")      |
| http://localhost:3333/dev/simular   | simular atraso/desvio e disparar notificações |

### Contas de demonstração

| Conta      | E-mail                    | Senha       | Observação                                                   |
| ---------- | ------------------------- | ----------- | ------------------------------------------------------------ |
| Passageira | `marina@email.com`        | `Senha@123` | favoritas, viagens e alerta de proximidade já criados        |
| Admin      | `admin@mobilidade.gov.br` | `Admin@123` | tem **2FA**: o código sai de `npm --prefix backend run totp` |

O código de 6 dígitos vale poucos segundos: rode o comando **depois** de digitar e-mail e senha e use na hora. Códigos
de recuperação da demonstração: `demo1-00001` a `demo1-00010`.

## 6. Verificar se está tudo certo

```bash
./GUIA/scripts/verificar.sh
```

Mostra a versão do Node, se o banco responde, se a API (porta 3333) e o app (porta 8081) estão no ar, se há celular
conectado e se o APK existe. Para os testes automáticos do código: `npm run check` (leva alguns minutos).

## 7. Usar o app no celular Android

Há três jeitos; o **B (APK por cabo USB)** é o mais confiável para a apresentação.

### A) Expo Go (só para ver rápido, sem instalar o APK)

1. Instale o **Expo Go** (Play Store), versão compatível com o Expo SDK 57.
2. Celular e notebook na **mesma rede Wi-Fi**. Libere as portas no firewall (seção 9).
3. `./GUIA/scripts/iniciar.sh --mobile` e escaneie o QR Code do terminal.

### B) APK pronto por cabo USB (recomendado)

O APK de `apk/mobilidade-urbana-1.0.0.apk` foi compilado para falar com a API em `http://localhost:3333`. No celular,
"localhost" é o próprio celular, então o `adb reverse` encaminha essa porta pelo cabo USB até a API do notebook.

1. No celular: **Configurações → Sobre o telefone** → toque 7 vezes em "Número da versão" (ou "Versão do MIUI/HyperOS")
   para liberar as **Opções do desenvolvedor**; ative **Depuração USB**. Em Xiaomi/POCO ative também
   **"Instalar via USB"** e **"Depuração USB (configurações de segurança)"**.
2. Ligue o cabo USB, destrave o celular e aceite **"Permitir depuração USB?"** (marque "Sempre permitir").
3. Com a API rodando (`./GUIA/scripts/iniciar.sh`, em outro terminal):

   ```bash
   ./GUIA/scripts/instalar-apk.sh
   ```

   O script confere o celular, instala o APK, abre o app e faz o `adb reverse tcp:3333 tcp:3333`.
   O Google Play Protect pode perguntar "Enviar o app para verificação?". Escolha **"Não enviar"** (ou "Enviar desta vez").

4. **Sempre que reconectar o cabo**, rode de novo `adb reverse tcp:3333 tcp:3333` (ou o `instalar-apk.sh`).
5. Entre com `marina@email.com` / `Senha@123`.

### C) APK com o IP do notebook (sem cabo, pela rede Wi-Fi)

Precisa do Android Studio/SDK (seção 8). Celular e notebook na mesma rede:

```bash
npm run android:apk -- --lan          # grava o IP do notebook no APK
adb install -r apk/mobilidade-urbana-1.0.0.apk
sudo ufw allow 3333/tcp               # se o firewall estiver ativo
```

### Espelhar o celular na tela do notebook (para apresentar)

Veja [SCRCPY.md](SCRCPY.md) ou rode `./GUIA/scripts/espelhar-celular.sh`.

## 8. Android Studio e SDK (só se for compilar o APK; opcional)

O APK pronto dispensa esta seção.

1. KVM (para o emulador): `sudo apt install -y qemu-kvm && sudo usermod -aG kvm $USER` (saia e entre de novo). Se
   reclamar, ative "Virtualization/VT-x/SVM" na BIOS.
2. Baixe o Android Studio (`.tar.gz`) em [developer.android.com/studio](https://developer.android.com/studio), extraia em
   `~/android-studio` e rode `~/android-studio/bin/studio.sh`. Aceite a instalação padrão (SDK em `~/Android/Sdk`).
3. Cole no fim do `~/.bashrc` e abra um terminal novo:

   ```bash
   export ANDROID_HOME="$HOME/Android/Sdk"
   export JAVA_HOME="$HOME/android-studio/jbr"
   export PATH="$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"
   ```

4. Compilar e abrir no emulador: `./android-linux.sh` (5 a 20 min na primeira vez). Só compilar: `npm run android:apk`.
   Mais detalhes: `docs/ANDROID.md`.

## 9. Firewall e rede

```bash
sudo ufw status                       # se estiver "inactive", não precisa fazer nada
sudo ufw allow from 192.168.0.0/16 to any port 3333 proto tcp     # API, só na rede local
sudo ufw allow from 192.168.0.0/16 to any port 8081 proto tcp     # app (Expo Go)
```

Use o IP do notebook na rede (`hostname -I`) quando precisar informá-lo. Pelo cabo USB (`adb reverse`) não precisa
liberar nada.

## 10. Problemas comuns

| Sintoma                                                | O que fazer                                                                                                   |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `permission denied` no Docker                          | `sudo usermod -aG docker $USER` e saia/entre de novo na sessão                                                |
| `porta 5434 em uso`                                    | outro PostgreSQL/contêiner usa a porta: `docker ps`, pare-o, ou mude a porta em `docker-compose.yml` e `.env` |
| `porta 3333/8081 em uso`                               | `./GUIA/scripts/parar.sh`; se persistir: `ss -ltnp \| grep -E '3333\|8081'` e encerre o processo              |
| `password authentication failed for user "dmr"`        | o usuário/senha do PostgreSQL não são `dmr/dmr`: refaça a seção 2.3 (opção B)                                 |
| App mostra "Sem conexão com o servidor"                | a API não está rodando; no celular por USB, rode `adb reverse tcp:3333 tcp:3333` de novo                      |
| `adb devices` mostra `unauthorized`                    | destrave o celular, aceite a janela de depuração; se não aparecer: `adb kill-server && adb start-server`      |
| `adb devices` vazio                                    | cabo só de carga, depuração USB desligada, ou falta a regra udev: `sudo apt install -y adb` e reconecte       |
| `INSTALL_FAILED_USER_RESTRICTED` (Xiaomi/POCO)         | ative "Instalar via USB" nas Opções do desenvolvedor e responda ao pedido na tela do celular                  |
| `INSTALL_FAILED_VERSION_DOWNGRADE`                     | desinstale o app antigo: `adb uninstall app.mobilidade.urbana`, depois instale de novo                        |
| Play Protect pergunta sobre "verificação de segurança" | responda no celular ("Não enviar"); a instalação só continua depois                                           |
| Mapa cinza / "Mapa base indisponível"                  | sem internet ou bloqueio de `tile.openstreetmap.org`; trajeto e paradas continuam aparecendo                  |
| Botão de aba do app não responde no Android            | já corrigido nesta versão (abas acima da barra do sistema); se vir de novo, reinstale o APK da pasta `apk/`   |
| `EBADENGINE` com Node 25                               | só um aviso; o recomendado é o Node 22                                                                        |
| `npm run setup` falha por rede                         | rode de novo; confira a internet (`npm config get registry`)                                                  |
| Códigos 2FA do admin "inválidos"                       | o relógio do notebook precisa estar certo (`timedatectl`); gere o código e use em até 30 s                    |

Mais: `docs/LINUX-MINT.md`, `docs/ANDROID.md` e `README.md`.
