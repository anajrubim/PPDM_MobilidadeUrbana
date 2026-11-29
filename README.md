# Mobilidade Urbana — Sprint 3

App de transporte público com **tudo da Sprint 1** (US01–US14: contas, linhas, paradas, mapa, favoritos, dashboard,
API segura, Git e pipeline) **e tudo da Sprint 2** (US15–US31, 65 pontos): planejar viagem com baldeação e tempo
estimado, ônibus em tempo real, notificações de atrasos e de itinerário, alertas de proximidade, histórico de viagens
e de notificações, avaliações e denúncias, compartilhamento de localização, uso sem internet com cache do mapa,
backups automáticos e compatibilidade Android **e tudo da Sprint 3 — versão 1.0.0** (US32–US57, painel admin no
celular e 17 RFs extras): painel administrativo com 2FA (linhas, paradas, CSV, manutenções, comunicados, relatórios,
moderação, tarifas, auditoria), tema escuro e preferências sincronizadas, zona tarifária e custo, economia de dados,
QR Code do ponto, busca por voz, fotos, cartão de transporte, viagem ativa por GPS com aviso de descida e recálculo,
rotas personalizadas e pontos por contribuição. Entrega e rastreabilidade: [docs/SPRINT-03.md](docs/SPRINT-03.md) e
[relatório final](docs/RELATORIO-FINAL.md).

> **Computador novo com Linux Mint / Ubuntu?** Siga o guia completo, do zero: [GUIA/INSTALAR-LINUX-MINT.md](GUIA/INSTALAR-LINUX-MINT.md)
> (com scripts prontos em `GUIA/scripts/`).
> e [GUIA/SCRCPY.md](GUIA/SCRCPY.md) (espelhar o celular no notebook). O guia antigo continua em [docs/LINUX-MINT.md](docs/LINUX-MINT.md).

| Pasta                | O que é                                                                                                                                                                                                                                                                                                                                                                                                                                   | Tecnologia                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `backend/`           | API REST                                                                                                                                                                                                                                                                                                                                                                                                                                  | Node.js 22, TypeScript, Express 5, PostgreSQL 16                     |
| `mobile/`            | App: **Android nativo** (`mobile/android/`, abre no Android Studio), Expo Go e navegador                                                                                                                                                                                                                                                                                                                                                  | React Native 0.86, Expo SDK 57, Expo Router, Leaflet + OpenStreetMap |
| `e2e/`               | Testes ponta a ponta (Playwright)                                                                                                                                                                                                                                                                                                                                                                                                  | Playwright                                                           |
| `docs/`              | [**Guia do projeto**](docs/GUIA-DO-PROJETO.md), entregas [Sprint 1](docs/SPRINT-01.md), [Sprint 2](docs/SPRINT-02.md) e [**Sprint 3**](docs/SPRINT-03.md), [painel admin](docs/ADMIN.md), [CSV](docs/CSV.md), [API](docs/API.md), [arquitetura](docs/ARQUITETURA.md), [ADRs](docs/adr/), [notificações](docs/NOTIFICACOES.md), [backups](docs/BACKUP.md) | —                                                                    |
| `GUIA/`              | **Só guia, sem código**: instalar no Linux Mint, espelhar o celular (scrcpy) e `scripts/` (`instalar-tudo.sh`, `iniciar.sh`, `parar.sh`, `verificar.sh`, `instalar-apk.sh`, `espelhar-celular.sh`)                                                                                                                                                                                                               | Markdown, Bash                                                       |
| `apk/`               | APK pronto (`mobilidade-urbana-1.0.0.apk`): fala com a API em `localhost:3333` pelo cabo USB (`adb reverse`); roda em celular (arm64) e no emulador (x86_64)                                                                                                                                                                                                                                                                              | Android 7.0+                                                         |
| `infra/`             | Banco (`db/`) e backups automáticos (`backup/`, US30)                                                                                                                                                                                                                                                                                                                                                                                     | Docker, pg_dump                                                      |
| `.github/workflows/` | Pipeline CI/CD (US14)                                                                                                                                                                                                                                                                                                                                                                                                                     | GitHub Actions                                                       |

---

## O que o produto final faz (versão 1.0.0)

| Sprint            | O que entrega                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1** (US01–US14) | cadastro e login (senha com hash, sessão que expira, recuperação por e-mail), editar conta, **lista e busca de linhas**, mapa com o trajeto, **paradas** com horários, localização do usuário, **favoritos**, dashboard de viagens, API com HTTPS/HSTS, Git e pipeline de CI                                                                                                                                                                                                                                                                                                               |
| **2** (US15–US31) | **planejar viagem** com baldeação e tempo estimado, ônibus em **tempo real** (simulado pela programação), notificações de atraso e de mudança de itinerário, **alertas de proximidade**, histórico de viagens e de notificações, avaliações e denúncias, **compartilhar localização**, **uso sem internet** com cache do mapa, backups automáticos, compatibilidade Android                                                                                                                                                                                                                |
| **3** (US32–US57) | **painel administrativo** com 2FA (linhas, paradas, importação CSV, manutenções, comunicados, relatórios com exportação, moderação de fotos/denúncias/sugestões, tarifas, auditoria), tema escuro e **preferências sincronizadas**, zona tarifária e **custo da viagem**, economia de dados, **QR Code do ponto**, busca por voz e leitura em voz alta, **fotos dos pontos**, **cartão de transporte** (só 4 últimos dígitos, recarga simulada), **viagem ativa por GPS** com aviso de descida e recálculo, rotas personalizadas, pontos por contribuição, sugestões, lugares perto de mim |

**Contas de demonstração** (criadas por `npm run seed`):

| Conta         | E-mail                    | Senha       | Observação                                                                                                                                                     |
| ------------- | ------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passageira    | `marina@email.com`        | `Senha@123` | favoritas, viagens e alertas; outras passageiras do seed: `pedro@`, `carla@`, `joao@email.com` (mesma senha)                                                   |
| Administrador | `admin@mobilidade.gov.br` | `Admin@123` | **2FA obrigatório**: o código de 6 dígitos sai de `npm --prefix backend run totp` (vale poucos segundos); códigos de recuperação `demo1-00001` a `demo1-00010` |

**Painel administrativo:** `http://localhost:8081/admin` no navegador, ou Perfil → "Painel administrativo" no app com a conta de
admin. Detalhes em [docs/ADMIN.md](docs/ADMIN.md); importação de CSV em [docs/CSV.md](docs/CSV.md) (modelos em `docs/csv-modelos/`).

**Testado em celular de verdade** (Xiaomi POCO F5, Android 15, USB): login, linhas, paradas, mapa com GPS, planejador, viagem ativa,
cartões, rotas, pontos, sugestões, tema/milhas/economia de dados, modo avião, painel admin com 2FA (criar linha, comunicado,
manutenção, relatórios, importação CSV, moderação), foto do ponto e notificações. O relatório do teste está em
`RESULTADO-CELULAR-SPRINT3.md` (fora do projeto) e os bugs achados nele foram corrigidos nesta versão: abas escondidas pelos
botões do Android 15, mapa "Carto escuro" que passou a exigir chave, teclado cobrindo a busca de parada no admin, envio de foto
que falhava no Expo 57 e botão de percurso simulado ausente no APK de release. Item que só uma pessoa testa (QR e código de
barras reais, voz, sensor de luz, andar de ônibus) está listado em [docs/sprint3/CHECKLIST-CELULAR.md](docs/sprint3/CHECKLIST-CELULAR.md).

---

## 1. O que instalar (uma vez)

| Programa                       | Windows                                                                            | Linux                                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Node.js 22 LTS**             | instalador em [nodejs.org](https://nodejs.org)                                     | NodeSource ou `nvm install 22` — passo a passo em [docs/LINUX-MINT.md](docs/LINUX-MINT.md)                      |
| **Docker** (para o PostgreSQL) | [Docker Desktop](https://www.docker.com/products/docker-desktop/) — deixe-o aberto | Docker Engine + plugin compose (`sudo apt install docker.io docker-compose-v2`) e seu usuário no grupo `docker` |
| Git (opcional)                 | [git-scm.com](https://git-scm.com)                                                 | `sudo apt install git`                                                                                          |

Confira no terminal (PowerShell no Windows): `node -v` (v22 ou mais novo) e `docker compose version`.

> Sem Docker? Dá para usar um PostgreSQL 14+ instalado no computador — veja a [seção 6](#6-sem-docker-postgresql-instalado).

---

## 2. Rodar — o jeito rápido

**Windows:** dê dois cliques em **`INICIAR-WINDOWS.bat`**.
**Linux:** no terminal, dentro desta pasta: `./iniciar-linux.sh`

Os dois fazem a mesma coisa que `npm start`: instalam as dependências (só na primeira vez), sobem o PostgreSQL no
Docker, criam os dados de demonstração e abrem a API e o app. Quando aparecer `Waiting on http://localhost:8081`,
abra **http://localhost:8081** no navegador.

**Conta de demonstração:** `marina@email.com` / `Senha@123` (favoritas, viagens, alerta de proximidade e uma viagem
planejada; a linha 232 tem um aviso de obra ativo). Outros passageiros do seed (avaliações e denúncias): `pedro@`,
`carla@` e `joao@email.com`, mesma senha. Ou crie a sua.

**Simular atraso/desvio (notificações, US17):** com a API rodando, abra **http://localhost:3333/dev/simular**.

Para parar: **Ctrl+C** no terminal. O banco continua no Docker (pare com `npm run db:down`).

---

## 3. Rodar — passo a passo (Windows e Linux, mesmos comandos)

Abra o **PowerShell** (Windows) ou o **terminal** (Linux) nesta pasta:

```bash
npm run setup     # instala backend/ e mobile/, cria backend/.env e o certificado HTTPS local
npm run db:up     # sobe o PostgreSQL no Docker (porta 5434) e espera ficar pronto
npm run seed      # cria as tabelas, 10 linhas, 69 paradas e a conta de demonstração
npm run dev       # sobe a API e o app no navegador
```

| Endereço                             | O que é                                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| http://localhost:8081                | **o app** (versão web)                                                                                     |
| http://localhost:3333/api/v1/health  | API (HTTP)                                                                                                 |
| https://localhost:3443/api/v1/health | API em **HTTPS** (certificado local: o navegador avisa que não é confiável — normal em desenvolvimento)    |
| http://localhost:3333/dev/emails     | **caixa de e-mails de teste** — o link de "Esqueci minha senha" chega aqui (só abre no próprio computador) |
| http://localhost:3333/dev/simular    | **simular atraso / desvio / suspensão** numa linha e disparar as notificações (só no próprio computador)   |

Também dá para subir cada parte num terminal separado: `npm run dev:api` e `npm run web`.

### No celular (Expo Go)

1. Instale o **Expo Go** (Play Store / App Store) — a versão compatível com o Expo SDK 57.
2. Celular e computador na **mesma rede Wi-Fi**.
3. Rode `npm run dev -- --mobile` e escaneie o QR Code que aparece no terminal (no iPhone, pela câmera).

O app descobre sozinho o endereço da API (o IP do computador, porta 3333). Se não conectar:

- **Windows:** permita o Node.js no Firewall do Windows (rede privada) ou libere as portas 3333 e 8081.
- **Linux:** `sudo ufw allow 3333/tcp && sudo ufw allow 8081/tcp` (se usar ufw).
- Ou informe o endereço manualmente. PowerShell: `$env:EXPO_PUBLIC_API_URL="http://192.168.0.10:3333"; npm run dev:app`
  · Linux: `EXPO_PUBLIC_API_URL=http://192.168.0.10:3333 npm run dev:app`

### No Android Studio (emulador ou celular)

Precisa do **Android Studio** com um emulador criado no _Device Manager_ (ex.: Pixel 7, Android 14).
Detalhes, opções e problemas comuns: [docs/ANDROID.md](docs/ANDROID.md).

**APK pronto no emulador, de uma vez** — **Windows:** dois cliques em **`ANDROID-WINDOWS.bat`** ·
**Linux:** `./android-linux.sh` · ou `npm run android`. Sobe banco + API, compila o APK
(5 a 20 min na primeira vez), liga o emulador, instala e abre o app. O APK fica em `apk/mobilidade-urbana-1.0.0.apk`.
Requer **Android 7.0 ou mais novo** (limite do React Native 0.86 — [ADR-001](docs/adr/ADR-001-android-minimo.md)).

**Pelo botão Run ▶ do Android Studio (debug):**

1. **Windows:** dois cliques em **`ANDROID-STUDIO-WINDOWS.bat`** (sobe banco, API e Metro e abre o Android Studio).
   **Linux:** `npm run db:up && npm run seed && npm run dev:android`.
2. No Android Studio: **File → Open → `mobile/android`**, espere o _Gradle sync_, escolha o emulador e clique em **Run ▶**.

No emulador o app usa a API em `http://10.0.2.2:3333` (o "localhost" do PC visto de dentro do emulador).

### APK pronto no celular (cabo USB)

O APK de `apk/mobilidade-urbana-1.0.0.apk` usa a API em `http://localhost:3333`; o `adb reverse` leva essa porta do celular até o
computador. Com a depuração USB ligada no celular e a API rodando (`npm run dev:api` ou `./GUIA/scripts/iniciar.sh`):

```bash
./GUIA/scripts/instalar-apk.sh        # instala, abre o app e liga o adb reverse
# ou à mão:
adb install -r apk/mobilidade-urbana-1.0.0.apk && adb reverse tcp:3333 tcp:3333
```

Refaça o `adb reverse` sempre que reconectar o cabo. Para usar sem cabo (Wi-Fi), compile com o IP do computador:
`npm run android:apk -- --lan`. Em Xiaomi/POCO ative "Instalar via USB" nas Opções do desenvolvedor.

---

## 4. Testes e verificação

```bash
npm run check          # lint + tipos + testes da API e do app (o mesmo que o CI roda)
npm test               # 538 testes da API (PostgreSQL real, banco dmr_test; cobertura mínima 90 %) + 229 do app (13 suítes)
npm run test:backend -- --coverage
```

> **Resultado real da última verificação (29/11/2026, Windows, Node 25, PostgreSQL 18):** app **229/229**; lint e tipos sem erro;
> API **532 a 533 de 538**. Os 5 a 6 que falham mudam a cada rodada e sempre com `error: impasse detectado` (deadlock do
> PostgreSQL no `TRUNCATE` do `beforeEach` em `backend/test/helpers.ts`): é uma corrida do próprio teste com o banco, não do
> produto, e não foi corrigida. Com o PostgreSQL 16 do `docker-compose.yml` (o suportado) os 538 passavam na verificação da Sprint 3
> ([docs/sprint3/VERIFICACAO.md](docs/sprint3/VERIFICACAO.md)).

**Ponta a ponta (Playwright)** — com a API e o app rodando (`npm run dev` em outro terminal):

```bash
npm run setup -- --e2e     # uma vez: instala o Playwright e o Chromium (o iPhone 13 usa WebKit: npx --prefix e2e playwright install --with-deps webkit)
npm run test:e2e           # 81 cenários (Sprints 1–3, app e painel admin) × 3 projetos: desktop, pixel7, iphone13
```

**Verificação completa de uma vez** (instala, sobe o banco, lint/tipos/testes, build, sobe API e app, E2E e
a imagem Docker de produção da API com HTTPS obrigatório;
resultado em `verificacao.log`): `npm run verify` · no Windows, dois cliques em **`VERIFICAR-WINDOWS.bat`**.

---

## 5. Comandos

| Comando                                                         | O que faz                                                                                                                              |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `npm start`                                                     | tudo de uma vez (setup se precisar, banco, seed, API + app)                                                                            |
| `npm run setup`                                                 | instala dependências, cria `backend/.env` e o certificado HTTPS                                                                        |
| `npm run db:up` / `db:down` / `db:reset`                        | sobe / para / apaga e recria o PostgreSQL do Docker                                                                                    |
| `npm run seed`                                                  | dados de demonstração (pode rodar de novo: não duplica)                                                                                |
| `npm run dev`                                                   | API + app no navegador · `npm run dev -- --mobile` para o QR Code do Expo Go                                                           |
| `npm run dev:api` / `npm run web` / `npm run dev:app`           | só a API / só o app web / só o Metro (Expo Go)                                                                                         |
| `npm run android`                                               | Android: banco + API, compila o APK, liga o emulador, instala e abre (`android:apk`, `android:emulador`, `android:instalar` separados) |
| `npm run dev:android`                                           | API + Metro para o botão Run ▶ do Android Studio                                                                                       |
| `npm run certs`                                                 | gera de novo o certificado HTTPS local (`-- --force`)                                                                                  |
| `npm test` / `npm run test:e2e` / `npm run check`               | testes / ponta a ponta / lint + tipos + testes                                                                                         |
| `npm run build`                                                 | compila a API (`backend/dist`) e exporta o app web (`mobile/dist`)                                                                     |
| `npm run verify`                                                | verificação completa com log                                                                       |
| `npm run backup` / `backup:list` / `restore -- <arquivo> --sim` | backup do banco agora, listar, restaurar (US30 — [docs/BACKUP.md](docs/BACKUP.md))                                                     |

---

## 6. Sem Docker (PostgreSQL instalado)

1. Instale o PostgreSQL 14+ ([Windows](https://www.postgresql.org/download/windows/) ·
   Linux `sudo apt install postgresql`).
2. Crie o usuário e os bancos (no `psql` como superusuário — no Linux `sudo -u postgres psql`):
   ```sql
   CREATE USER dmr WITH PASSWORD 'dmr';
   CREATE DATABASE dmr OWNER dmr;
   CREATE DATABASE dmr_test OWNER dmr;
   ```
3. Em `backend/.env`, troque a porta `5434` por `5432` em `DATABASE_URL` e `TEST_DATABASE_URL`.
4. `npm run setup`, `npm run seed` e `npm run dev` (ou `npm start -- --no-docker`).

---

## 7. Problemas comuns

| Sintoma                                                | Solução                                                                                                                                                    |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Docker não encontrado` / `não está rodando`           | abra o Docker Desktop (Windows) ou `sudo systemctl start docker` (Linux)                                                                                   |
| `porta 5434 já está em uso`                            | outro PostgreSQL/container está na porta: pare-o ou mude a porta em `docker-compose.yml` e no `backend/.env`                                               |
| `porta 3333/8081 em uso`                               | feche a execução anterior (Ctrl+C) ou o processo que usa a porta                                                                                           |
| App mostra "Sem conexão com o servidor"                | a API não está rodando, ou (no celular) o firewall está bloqueando a porta 3333                                                                            |
| `npm run setup` falha no Windows com erro de permissão | feche o VS Code/terminais que estejam usando a pasta e rode de novo                                                                                        |
| Mapa cinza com o aviso "Mapa base indisponível"        | sem internet (ou firewall/Portmaster bloqueando `tile.openstreetmap.org` e `server.arcgisonline.com`): trajeto, paradas e localização continuam aparecendo |
| Aviso `EBADENGINE` com Node 25                         | só um aviso; o recomendado é o Node 22 LTS (testado também no 25)                                                                                          |
| Android: "Sem conexão com o servidor" no emulador      | a API precisa estar rodando no PC (`npm run dev:api`); veja [docs/ANDROID.md](docs/ANDROID.md)                                                             |
| Linux: `permission denied` no Docker                   | `sudo usermod -aG docker $USER` e entre de novo na sessão                                                                                                  |

---

## 8. Produção (US13/US14)

- `docker compose --profile prod up -d --build` sobe PostgreSQL + API com **HTTPS obrigatório**
  (`FORCE_HTTPS=true`) + **backups a cada 24 h** (serviço `backup`, US30). Antes, crie um `.env` na raiz com
  `JWT_SECRET` (32+ caracteres), `POSTGRES_PASSWORD`, `SMTP_URL`, `PUBLIC_SHARE_URL` (endereço público dos links
  de compartilhamento, ex.: `https://seu-dominio/s`), `BACKUP_DIR` (pasta do servidor secundário) e aponte
  `TLS_DIR`/`TLS_CERT`/`TLS_KEY` para o certificado do domínio. Push remoto: `PUSH_PROVIDER=expo` ([docs/NOTIFICACOES.md](docs/NOTIFICACOES.md)).
- **Pipeline** (`.github/workflows/ci.yml`): a cada push/PR roda lint, tipos, testes (com PostgreSQL), build e E2E;
  na `main` ou numa tag `v*` publica a imagem da API no GitHub Container Registry e, se os segredos
  `DEPLOY_HOST`, `DEPLOY_USER` e `DEPLOY_SSH_KEY` estiverem configurados, atualiza o servidor por SSH.
- **Git:** histórico por funcionalidade e tag `v0.2.0-sprint2`. Para publicar:
  `git remote add origin <url-do-repositório>` e `git push -u origin main --tags`.

---

## 9. Painel administrativo

Abra `http://localhost:8081/admin` (ou Perfil → "Painel administrativo" no celular) e entre com
`admin@mobilidade.gov.br` / `Admin@123`; o código 2FA de demonstração sai de `npm --prefix backend run totp`.
Tudo sobre o painel em [docs/ADMIN.md](docs/ADMIN.md); importação em [docs/CSV.md](docs/CSV.md).

Opcional e fora da versão 1.0.0: push com o app fechado (depende do projeto Firebase,
[docs/NOTIFICACOES.md](docs/NOTIFICACOES.md)).
