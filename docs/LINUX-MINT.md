# Rodar o projeto num computador novo com Linux Mint

> **Versão revisada e mais completa:** [`GUIA/INSTALAR-LINUX-MINT.md`](../GUIA/INSTALAR-LINUX-MINT.md), com scripts em `GUIA/scripts/`
> (`instalar-tudo.sh`, `iniciar.sh`, `parar.sh`, `verificar.sh`, `instalar-apk.sh`, `espelhar-celular.sh`). Este arquivo continua válido.

Guia completo, do zero, para o **Linux Mint 22** (base Ubuntu 24.04). Serve também para Ubuntu 24.04 e derivados.
Todos os comandos vão no **Terminal** (menu → Terminal). Onde aparecer `sudo`, o sistema pede a sua senha.

Resumo: instalar Node.js 22, Docker e Git → copiar a pasta do projeto → `./iniciar-linux.sh` → abrir
http://localhost:8081.

---

## 1. Instalar os programas (uma vez)

### 1.1 Ferramentas básicas

```bash
sudo apt update
sudo apt install -y curl git ca-certificates build-essential
```

### 1.2 Node.js 22 (LTS)

O Node do repositório do Mint é antigo; use o pacote oficial do NodeSource:

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v      # deve mostrar v22.x
npm -v
```

> Alternativa sem `sudo`: [nvm](https://github.com/nvm-sh/nvm) → `nvm install 22 && nvm use 22`.

### 1.3 Docker (para o banco PostgreSQL)

```bash
sudo apt install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
```

**Saia da sessão e entre de novo** (ou reinicie) para o grupo `docker` valer. Depois confira:

```bash
docker run --rm hello-world
docker compose version
```

> Prefere não usar Docker? Veja a [seção 6](#6-sem-docker-postgresql-instalado-no-mint).

---

## 2. Copiar o projeto para o Mint

Escolha **um** dos jeitos.

**Pelo zip `Mobilidade-Urbana-1.0.0.zip` (o mais simples):** copie o zip para a pasta pessoal e descompacte
(botão direito → "Extrair aqui", ou `cd ~ && unzip Mobilidade-Urbana-1.0.0.zip`). Ele cria a pasta `~/Sprint03`, já
sem `node_modules` e com o histórico Git, o APK e o vídeo. Siga direto para a seção 3, usando `~/Sprint03`.

**A) Pelo pacote Git (recomendado — vem com todo o histórico e as tags):** copie o arquivo `sprint03.bundle`
(pendrive, rede, nuvem) para a pasta pessoal e rode:

```bash
cd ~
git clone sprint03.bundle Mobilidade-Urbana
cd Mobilidade-Urbana
git checkout sprint3
```

**B) Copiando a pasta `Sprint03`:** copie a pasta inteira, **mas sem as pastas `node_modules`** (elas têm programas
compilados para Windows e não funcionam no Linux). Se elas vierem junto, apague antes de continuar:

```bash
cd ~/Sprint03
rm -rf node_modules backend/node_modules mobile/node_modules e2e/node_modules
chmod +x *.sh mobile/android/gradlew
```

O `chmod` devolve a permissão de execução dos scripts, que se perde ao copiar por pendrive formatado no Windows.

Nos próximos passos, "pasta do projeto" é `~/Sprint03` (zip ou jeito B) ou `~/Mobilidade-Urbana` (jeito A).

---

## 3. Rodar — o jeito rápido

Na pasta do projeto:

```bash
./iniciar-linux.sh
```

Na primeira vez ele instala as dependências (alguns minutos), cria o `backend/.env`, sobe o PostgreSQL no Docker,
cria as tabelas e os dados de demonstração e abre a API e o app. Quando aparecer `Waiting on http://localhost:8081`,
abra **http://localhost:8081** no navegador (Firefox ou Chrome).

| Conta                                         | E-mail                    | Senha       |
| --------------------------------------------- | ------------------------- | ----------- |
| Passageira de demonstração                    | `marina@email.com`        | `Senha@123` |
| Admin (painel em http://localhost:8081/admin) | `admin@mobilidade.gov.br` | `Admin@123` |

O admin tem 2FA: num **segundo terminal**, na pasta do projeto, `npm --prefix backend run totp` mostra o código de 6
dígitos da hora. Códigos de recuperação da demonstração: `demo1-00001` a `demo1-00010`.

Para parar: **Ctrl+C** no terminal. O banco continua no Docker; para desligá-lo: `npm run db:down`.

---

## 4. Rodar — passo a passo (o que o script faz)

```bash
npm run setup     # instala backend/ e mobile/, cria backend/.env e o certificado HTTPS local
npm run db:up     # sobe o PostgreSQL no Docker (porta 5434) e espera ficar pronto
npm run seed      # cria as tabelas, a rede de demonstração e as contas
npm run dev       # sobe a API (porta 3333) e o app no navegador (porta 8081)
```

| Endereço                            | O que é                                           |
| ----------------------------------- | ------------------------------------------------- |
| http://localhost:8081               | o app (versão web)                                |
| http://localhost:8081/admin         | painel administrativo                             |
| http://localhost:3333/api/v1/health | API (confere se está no ar)                       |
| http://localhost:3333/dev/emails    | caixa de e-mails de teste ("Esqueci minha senha") |
| http://localhost:3333/dev/simular   | simular atraso/desvio e disparar notificações     |

### No celular com o Expo Go

1. Instale o **Expo Go** (compatível com o Expo SDK 57) no celular; celular e computador na mesma rede Wi-Fi.
2. Libere as portas no firewall do Mint (se estiver ativo): `sudo ufw allow 3333/tcp && sudo ufw allow 8081/tcp`.
3. Rode `./iniciar-linux.sh --mobile` e escaneie o QR Code do terminal.

### Instalar o APK num celular Android

O APK de `apk/mobilidade-urbana-1.0.0.apk` procura a API em `http://localhost:3333`. Com o celular ligado por **cabo USB** (depuração USB
ligada), rode `./GUIA/scripts/instalar-apk.sh`: ele instala o APK e faz o `adb reverse tcp:3333 tcp:3333`. Para usar **sem cabo**, compile um
APK com o IP deste computador gravado (precisa do Android Studio, seção 5) e instale:

```bash
sudo apt install -y adb
npm run android:apk -- --lan          # grava o IP do computador na rede Wi-Fi
adb install -r apk/mobilidade-urbana-1.0.0.apk
sudo ufw allow 3333/tcp               # se o firewall estiver ativo
```

Celular e computador na mesma rede Wi-Fi, com a API rodando (`npm run dev:api`).

---

## 5. Android Studio e emulador no Mint (opcional, para compilar o APK)

1. **Virtualização (KVM)** — o emulador precisa dela:
   ```bash
   sudo apt install -y qemu-kvm
   sudo usermod -aG kvm $USER        # saia e entre de novo na sessão
   ```
   Se o emulador reclamar de KVM, ative "Virtualization/VT-x/SVM" na BIOS.
2. **Android Studio:** baixe o `.tar.gz` em [developer.android.com/studio](https://developer.android.com/studio),
   extraia em `~/android-studio` e abra com `~/android-studio/bin/studio.sh`. Na primeira abertura, aceite a
   instalação padrão (ela baixa o SDK em `~/Android/Sdk`).
3. No Android Studio: **More Actions → Virtual Device Manager → Create device** (ex.: Pixel 7, Android 14 ou mais
   novo), sem senha de bloqueio de tela.
4. Variáveis de ambiente (cole no fim do `~/.bashrc` e abra um terminal novo):
   ```bash
   export ANDROID_HOME="$HOME/Android/Sdk"
   export JAVA_HOME="$HOME/android-studio/jbr"
   export PATH="$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"
   ```
5. Compilar, ligar o emulador, instalar e abrir o app, tudo de uma vez:
   ```bash
   ./android-linux.sh
   ```
   A primeira compilação leva de 5 a 20 minutos. O APK sai em `apk/mobilidade-urbana-1.0.0.apk`.
   No emulador o app usa a API em `http://10.0.2.2:3333` (o computador visto de dentro do emulador).

Mais detalhes em [ANDROID.md](ANDROID.md).

---

## 6. Sem Docker (PostgreSQL instalado no Mint)

```bash
sudo apt install -y postgresql-16
sudo -u postgres psql -c "CREATE USER dmr WITH PASSWORD 'dmr';"
sudo -u postgres psql -c "CREATE DATABASE dmr OWNER dmr;"
sudo -u postgres psql -c "CREATE DATABASE dmr_test OWNER dmr;"
```

Depois, na pasta do projeto:

```bash
npm run setup
sed -i 's/localhost:5434/localhost:5432/g' backend/.env     # o PostgreSQL instalado usa a porta 5432
npm run seed
npm start -- --no-docker
```

---

## 7. Testes (opcional)

```bash
npm run check                        # lint + tipos + testes da API (538) e do app (229)
npm run setup -- --e2e               # uma vez: instala o Playwright
npx --prefix e2e playwright install --with-deps chromium webkit
npm run test:e2e                     # 81 cenários × 3 aparelhos (com a API e o app rodando)
```

Os testes da API usam o banco `dmr_test` (criado pelo `npm run db:up` ou pelo passo da seção 6).

---

## 8. Problemas comuns no Linux

| Sintoma                                                                       | Solução                                                                                       |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `permission denied ... docker.sock`                                           | faltou entrar de novo na sessão depois do `usermod -aG docker` (ou rode `newgrp docker`)      |
| `Docker não está rodando`                                                     | `sudo systemctl start docker`                                                                 |
| `./iniciar-linux.sh: Permissão negada`                                        | `chmod +x *.sh mobile/android/gradlew`                                                        |
| Erros estranhos de módulos nativos (`sharp`, `esbuild`, "invalid ELF header") | as `node_modules` vieram do Windows: apague-as (seção 2B) e rode `npm run setup`              |
| `porta 5434 já está em uso`                                                   | outro PostgreSQL/container usa a porta: `docker ps` e pare-o, ou use a seção 6                |
| `porta 3333/8081 em uso`                                                      | feche a execução anterior (Ctrl+C) ou `fuser -k 3333/tcp 8081/tcp`                            |
| Metro: `ENOSPC: System limit for number of file watchers reached`             | `echo fs.inotify.max_user_watches=524288 \| sudo tee -a /etc/sysctl.conf && sudo sysctl -p`   |
| Celular não conecta na API                                                    | mesma rede Wi-Fi e `sudo ufw allow 3333/tcp`; ou cabo USB com `adb reverse tcp:3333 tcp:3333` |
| Mapa cinza "Mapa base indisponível"                                           | sem internet: trajeto, paradas e localização continuam aparecendo                             |
| Emulador: `/dev/kvm` sem permissão                                            | `sudo usermod -aG kvm $USER` e entre de novo na sessão                                        |
