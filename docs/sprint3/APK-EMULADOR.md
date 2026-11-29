# APK no emulador Android — versão 1.0.0

**Data:** 28/11/2026
**Emulador:** Android Studio, AVD `Sprint3_Teste` (perfil Pixel 7, imagem Google Play x86_64, página de 16 KB) — **Android 17 (API 37)**
**APK:** `apk/mobilidade-urbana-1.0.0.apk` — **85,0 MB** (release, JavaScript embutido, ABIs `x86_64` e `arm64-v8a`), pacote `app.mobilidade.urbana`, versão 1.0.0
**API:** `http://10.0.2.2:3333` (PostgreSQL no Docker na porta 5434, seed de demonstração)

## Tempo de build

| Build                                                                             | Tempo       |
| --------------------------------------------------------------------------------- | ----------- |
| Primeiro build release (Gradle do zero, 713 tarefas, C++ das bibliotecas nativas) | 13 min 12 s |
| Rebuild após a correção do cabeçalho HTTP (incremental)                           | 2 min 37 s  |

Ambiente: Windows 11, Node 25.2.1, JDK 17, Docker Desktop 4.91 (engine 29.8).

## Roteiro

| #   | Item                                                                       | Resultado          | Observações                                                                                                                                                                                                                     | Print                                                                 |
| --- | -------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1   | Abrir o app                                                                | ok                 | Tutorial de 5 passos aparece na primeira abertura; "Pular" leva ao login                                                                                                                                                        | `apk-abertura.png`, `apk-login.png`                                   |
| 2   | Login marina@email.com / Senha@123                                         | ok (após correção) | No primeiro APK todo acesso à API falhava com "Sem conexão com o servidor" — ver Correções                                                                                                                                      | `apk-inicio.png`                                                      |
| 3   | Início                                                                     | ok                 | Saudação, resumo de 30 dias, aviso de serviço da linha 232, favoritas com previsão, economia do mês                                                                                                                             | `apk-inicio.png`                                                      |
| 4   | Linhas — busca "175"                                                       | ok                 | 3 resultados (175, 175B, 175E)                                                                                                                                                                                                  | `apk-linhas-busca-175.png`                                            |
| 5   | Detalhe da linha com mapa                                                  | ok                 | Mapa OpenStreetMap com o trajeto e as 12 paradas                                                                                                                                                                                | `apk-linha-175-detalhe.png`                                           |
| 6   | Paradas                                                                    | ok                 | 69 pontos, ordenados por distância (posição do emulador em São José dos Campos)                                                                                                                                                 | `apk-paradas.png`                                                     |
| 7   | Planejar viagem                                                            | ok                 | Minha localização → Vila Ema (final): 3 opções com caminhada, espera, tarifa                                                                                                                                                    | `apk-planejar.png`, `apk-planejar-opcao.png`                          |
| 8   | Iniciar viagem → Simular percurso                                          | ok                 | Viagem ativa; simulação vai do embarque até "Você chegou: Vila Ema (final)" (2,9 km); pesquisa de embarque e +1 ponto. No APK release o botão só aparece abrindo `mobilidade://trip/active?demo=1` (por projeto: `demoAllowed`) | `apk-viagem.png`, `apk-viagem-simulada.png`                           |
| 9   | Preferências → tema escuro                                                 | ok                 | Tema aplicado na hora em todo o app                                                                                                                                                                                             | `apk-tema-escuro.png`                                                 |
| 10  | Cartões → novo pelo número 1234567890                                      | ok                 | Cartão salvo como "•••• 7890", saldo R$ 0,00                                                                                                                                                                                    | `apk-cartoes.png`, `apk-cartao-novo.png`                              |
| 11  | Recarga simulada                                                           | ok                 | R$ 20,00 → "Novo saldo: R$ 20,00"                                                                                                                                                                                               | `apk-cartao-recarga.png`                                              |
| 12  | Perfil → Painel administrativo (admin@mobilidade.gov.br / Admin@123 + 2FA) | ok                 | Código de `npm --prefix backend run totp` aceito; painel mostra indicadores e atalhos                                                                                                                                           | `apk-admin-entrada.png`, `apk-admin-painel.png`                       |
| 13  | Ler QR                                                                     | ok                 | Pede a permissão de câmera; após permitir, abre a visualização da câmera. Pelo código digitado "P001" abre o ponto Terminal Central                                                                                             | `apk-ler-qr.png`, `apk-ler-qr-permissao.png`, `apk-ler-qr-camera.png` |

Prints em `docs/prints/sprint3/apk-*.png`.

## Correções feitas

| Arquivo                                  | Motivo                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mobile/src/lib/api.ts`                  | O cabeçalho `X-Device-Label` era montado como `Android · <modelo>`. O OkHttp (Android) só aceita ASCII em cabeçalhos e rejeitava o "·", então **toda** requisição do app nativo falhava antes de sair do aparelho ("Sem conexão com o servidor"). Agora usa `Android - <modelo>` e o modelo fica só com caracteres ASCII. A API já limpava esse texto, nada muda no servidor. `api.test.ts` continua passando (9/9). |
| `scripts/android.mjs`, `scripts/dev.mjs` | A checagem de saúde esperava `mobilidade-urbana-sprint-02`, mas a API da Sprint 3 responde `mobilidade-urbana-sprint-03`. Com isso o `ANDROID-WINDOWS.bat` dava "A API não respondeu em 60 s" mesmo com a API no ar (e numa segunda execução diria que a porta 3333 está ocupada por outro programa). Mensagens ajustadas para Sprint 3.                                                                             |

## Observações

- **Emulador `Pixel_7`:** tem senha de bloqueio de tela configurada; o Android fica com o usuário bloqueado (`RUNNING_LOCKED`) e o app instalado não consegue abrir. O teste foi feito num AVD novo, `Sprint3_Teste`, com a mesma imagem do sistema. O `Pixel_7` não foi alterado.
- **Celular conectado por USB:** com um celular e o emulador ligados ao mesmo tempo, `adb install` exige escolher o aparelho. Usado `ANDROID_SERIAL=emulator-5554`; o app não foi instalado no celular. O passo `emulador` do script também considera o celular como "já conectado" e não liga o emulador.
- **Fuso horário:** a imagem do emulador vem em GMT; com isso o planejador mostrava saídas como "Amanhã · 11:59". Com o fuso `America/Sao_Paulo` (como num celular no Brasil) os horários ficam corretos.
- **Prévias de mapa em Preferências:** as miniaturas de OpenStreetMap, Esri e Carto aparecem bloqueadas pelos provedores ("Access blocked", "API key required"). Os mapas das telas (linha, viagem, ponto) carregam normalmente.
- **Linhas:** o seed informa 10 linhas; o app e o painel mostram 9 ativas.
- **Docker Desktop:** na primeira abertura travou com erro em `sailor-ingest.sock`; resolvido fechando todos os processos do Docker e abrindo de novo.
