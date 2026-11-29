# Guia do projeto — Mobilidade Urbana (v1.0.0, Sprints 1 a 3)

Aplicativo de transporte público: consulta de linhas e paradas, mapa, favoritos (Sprint 1) e, na Sprint 2,
planejamento de viagem com baldeação, ônibus ao vivo, notificações, histórico, avaliações, denúncias,
compartilhamento de localização e uso sem internet. A Sprint 3 fecha a versão 1.0.0 com o painel administrativo
dentro do próprio app (também no celular), 2FA, preferências sincronizadas, viagem ativa por GPS, QR Code, voz,
fotos dos pontos, cartão de transporte, rotas personalizadas, tarifas e pontos por contribuição.

## 1. Visão geral

| Parte                | Pasta                          | Tecnologia                                                  | Papel                                             |
| -------------------- | ------------------------------ | ----------------------------------------------------------- | ------------------------------------------------- |
| API                  | `backend/`                     | Node.js 22, TypeScript, Express 5, Zod, PostgreSQL 16       | regras de negócio, dados, segurança, notificações |
| App                  | `mobile/`                      | React Native 0.86, Expo SDK 57, Expo Router, TanStack Query | Android nativo, Expo Go e navegador               |
| Testes ponta a ponta | `e2e/`                         | Playwright                                                  | o app web real contra a API real; vídeo do tour   |
| Infra                | `docker-compose.yml`, `infra/` | Docker, GitHub Actions                                      | banco, imagem da API, backups, CI/CD              |
| Scripts              | `scripts/`                     | Node (sem bash)                                             | os mesmos comandos no Windows e no Linux          |

Requisitos não funcionais atendidos: React Native + Node.js compilado para Android (RNF1), HTTPS e senhas com bcrypt
(RNF5), backups a cada 24 h (RNF6), cache e modo offline para economizar dados (RNF7), Android 7.0+ (RNF8 — ver
ADR-001), Git + pipeline automatizado (RNF9), arquitetura modular por domínio (RNF10).

## 2. Backend

### Organização

```
backend/src/
  app.ts            monta o Express: segurança, logs, rotas, tratador de erros
  server.ts         sobe HTTP/HTTPS, migrações e o monitor de notificações
  config.ts         variáveis de ambiente validadas (Zod)
  db/               pool, migrações SQL, seed e rede de demonstração
  lib/              auth (JWT), erros, validação, e-mail, ferramentas de dev
  modules/
    auth/           cadastro, login, recuperação de senha (US01–US03)
    me/             perfil, favoritos, viagens/histórico, dashboard (US04, US11, US12, US19)
    transit/        linhas, paradas, programação de horários (US05–US09)
    planner/        planejamento com baldeação e tempo estimado (US15, US26)
    realtime/       ônibus simulados, avisos de serviço, alertas de proximidade, monitor (US16–US18)
    notifications/  histórico, preferências, aparelhos, push (US17, US20)
    community/      avaliações e denúncias (US21–US25)
    share/          link público de localização (US29)
```

### Decisões importantes

- **Rede em memória** (`NetworkCache`): linhas e paradas mudam pouco; consultar da memória deixa o planejador
  e as previsões rápidos (RNF4).
- **Tempo real simulado** de forma determinística a partir da programação (ADR-002). O contrato da API já é o de um
  feed real.
- **Notificações gravadas primeiro, push depois** (ADR-003): o histórico nunca perde nada e o push é plugável.
- **Segurança:** tokens de redefinição e de compartilhamento guardados só como SHA-256; logs mascaram tokens;
  limites por IP (login) e por usuário (escritas, denúncias, compartilhamentos); ferramentas de dev só locais;
  dados públicos (avaliações, denúncias, link) sem e-mail nem id de usuário; localização apagada ao encerrar.
- **Testes contra PostgreSQL real** (banco `dmr_test` recriado a cada execução), com relógio fixo para previsões
  determinísticas (21/09/2026 09:00).

## 3. App

### Telas (`mobile/src/app`)

| Tela                                                                                                                         | Arquivo                                                  | Histórias                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------- |
| Login, cadastro, esqueci/nova senha                                                                                          | `login`, `register`, `forgot-password`, `reset-password` | US01–US03                                                                 |
| Início (dashboard)                                                                                                           | `(tabs)/home`                                            | US12, US15, US17, US20                                                    |
| Linhas · Paradas · Mapa · Perfil                                                                                             | `(tabs)/*`                                               | US05, US06, US08, US10, US11                                              |
| Linha (trajeto, paradas, ao vivo, avaliação, denúncias)                                                                      | `lines/[id]/index`                                       | US07–US09, US16, US21–US24                                                |
| Ponto de parada                                                                                                              | `stops/[id]`                                             | US09, US15, US16, US18                                                    |
| Registrar viagem                                                                                                             | `lines/[id]/trip`                                        | US12                                                                      |
| Planejar viagem                                                                                                              | `plan`                                                   | US15, US26                                                                |
| Acompanhar ônibus                                                                                                            | `live/[lineId]`                                          | US16                                                                      |
| Notificações · Preferências                                                                                                  | `notifications`, `notification-settings`                 | US17, US20, US25                                                          |
| Alertas de proximidade                                                                                                       | `alerts/index`, `alerts/new`                             | US18                                                                      |
| Histórico de viagens                                                                                                         | `history`                                                | US19                                                                      |
| Avaliar linha                                                                                                                | `lines/[id]/rate`                                        | US21, US22                                                                |
| Denúncias · Denunciar                                                                                                        | `lines/[id]/reports`, `lines/[id]/report`                | US23–US25                                                                 |
| Compartilhar localização                                                                                                     | `share`                                                  | US29                                                                      |
| Usar sem internet                                                                                                            | `offline`                                                | US27, US28                                                                |
| Editar conta                                                                                                                 | `account`                                                | US04                                                                      |
| **Sprint 3**                                                                                                                 |                                                          |                                                                           |
| Login com 2FA · Segurança (2FA, aparelhos)                                                                                   | `login-mfa`, `security`                                  | US55, RF63                                                                |
| Preferências (tema, km/mi, dados, mapa, voz, resumo diário)                                                                  | `preferences`                                            | US39, US40, US43, US44, US54, RF48                                        |
| Tutorial inicial                                                                                                             | `onboarding`                                             | US56                                                                      |
| Viagem ativa (embarque por GPS, aviso de descida, recálculo)                                                                 | `trip/active`                                            | US50, US51, US53, RF81                                                    |
| Ler QR do ponto · link do QR                                                                                                 | `scan`, `p/[code]`                                       | US45                                                                      |
| Cartões de transporte (código de barras, recarga simulada)                                                                   | `cards/index`, `cards/new`                               | US49                                                                      |
| Rotas personalizadas                                                                                                         | `routes/index`, `routes/edit`                            | US52                                                                      |
| Pontos e conquistas · Sugestões · Lugares · Emergência                                                                       | `points`, `suggestions`, `places`, `emergency`           | US57, RF42, RF43, RF25, RF61 (RF65: recentes e frequentes no PlacePicker) |
| Estilo do favorito                                                                                                           | `lines/[id]/style`                                       | RF47                                                                      |
| Painel admin (login, visão geral, linhas, paradas, CSV, manutenções, comunicados, relatórios, moderação, tarifas, auditoria) | `admin/*`                                                | US32–US38, RQ-ADM-MOBILE, RF37, RF63, RF75                                |

### Peças centrais (`mobile/src`)

- `lib/api.ts` — cliente HTTP (token, timeout, erros amigáveis, avisa o estado da rede).
- `lib/query.tsx` — React Query com cache salvo no aparelho; `useApi(path, { fallback })`.
- `lib/network.ts` · `components/OfflineBanner.tsx` — estado da conexão e faixa "sem conexão".
- `lib/schedule.ts` — previsões calculadas no aparelho (offline).
- `lib/notifications.ts` · `components/NotificationsBridge.tsx` — notificações do sistema.
- `components/map/` — mapa Leaflet (WebView/iframe) com trajetos, paradas, ônibus e cache de tiles.
- `components/ui.tsx` — componentes do UI kit (`Mobilidade_Urbana_Todas_as_Telas.html`).
- `lib/active-trip.ts` — máquina de estados da viagem ativa (pura, testada sem GPS).
- `lib/preferences.tsx` · `lib/theme` — preferências sincronizadas e tema claro/escuro.
- `lib/data-saver.ts` · `lib/network-version.ts` — economia de dados e recarga quando o admin muda a rede.
- `components/admin/` — casca do painel (abas/barra lateral), listas, formulários, editor de trajeto e gráficos.

## 4. Fluxos principais

**Planejar → acompanhar → chegar:** Início "Para onde vamos?" → escolhe destino → opções com tempo estimado →
"Acompanhar ônibus" (contagem regressiva) → "Avisar quando estiver chegando" (alerta) → "Compartilhar rota" com
alguém → "Salvar no histórico" / "Fiz esta viagem".

**Aviso de atraso:** monitor da API (30 s) detecta atraso/desvio numa favorita → grava a notificação → o app a busca
(20 s) e mostra no Android → toque abre a linha.

**Sem internet:** "Usar sem internet" baixa a rede → sem conexão, o app mostra o que está salvo e calcula os
horários pela programação → a conexão volta e tudo se atualiza.

**Viagem ativa:** Planejar → "Iniciar viagem" → o app confirma o embarque quando a velocidade e a posição batem com
o ônibus → avisa "desça no próximo ponto" → se sair do trajeto por 30 s, recalcula → ao chegar pergunta se o
embarque deu certo (RF81).

**Admin muda a rede:** edita uma linha no painel (celular ou computador) → auditoria → `NOTIFY network_changed` →
cache da API recarrega e a versão da rede sobe → o app vê o novo `X-Network-Version` e recarrega linhas e paradas.

## 5. Como rodar e testar

Ver o [README](../README.md): `npm start` (tudo), `npm run check` (lint + tipos + testes), `npm run test:e2e`,
`npm run verify` (verificação completa com log), `npm run android` (APK no emulador).

## 6. Decisões registradas

[ADR-001 Android mínimo](adr/ADR-001-android-minimo.md) · [ADR-002 Tempo real simulado](adr/ADR-002-tempo-real-simulado.md) ·
[ADR-003 Notificações sem Firebase](adr/ADR-003-notificacoes-sem-firebase.md) · [ADR-004 Offline](adr/ADR-004-offline.md) ·
[ADR-005 Painel admin no app](adr/ADR-005-painel-admin-no-app.md) · [ADR-006 2FA TOTP](adr/ADR-006-2fa-totp.md) ·
[ADR-007 Recursos nativos](adr/ADR-007-recursos-nativos.md) · [ADR-008 Escrita na rede](adr/ADR-008-escrita-na-rede.md) ·
[ADR-009 Sincronização](adr/ADR-009-sincronizacao.md) · [ADR-010 Viagem ativa](adr/ADR-010-viagem-ativa.md) ·
[ADR-011 Regra tarifária](adr/ADR-011-regra-tarifaria.md)
