# API — referência (Sprints 1, 2 e 3)

Base: `http://localhost:3333/api/v1` (HTTPS: `https://localhost:3443/api/v1`).
Respostas de sucesso: `{ "data": ... }`. Erros: `{ "error": { "code", "message", "details?" } }`.
Rotas marcadas com 🔒 exigem `Authorization: Bearer <token>`.

## Saúde

| Método | Rota      | Descrição                               |
| ------ | --------- | --------------------------------------- |
| GET    | `/health` | `{ status, app, time, version, https }` |

## Autenticação (US01–US03)

| Método | Rota                    | Corpo                       | Resposta                                                          |
| ------ | ----------------------- | --------------------------- | ----------------------------------------------------------------- |
| POST   | `/auth/register`        | `{ name, email, password }` | 201 `{ token, user }` · 409 `email_taken` · 422 validação         |
| POST   | `/auth/login`           | `{ email, password }`       | 200 `{ token, user }` · 401                                       |
| POST   | `/auth/forgot-password` | `{ email }`                 | 202 (mesma resposta exista ou não a conta) · 503 se o SMTP falhar |
| POST   | `/auth/reset-password`  | `{ token, password }`       | 204 · 400 link inválido/expirado/usado                            |

Senha: 8 a 128 caracteres, com letras e números. Limite de 30 tentativas a cada 15 min por IP em produção.

## Conta 🔒 (US04)

| Método | Rota           | Corpo                              | Resposta                                                               |
| ------ | -------------- | ---------------------------------- | ---------------------------------------------------------------------- |
| GET    | `/me`          | —                                  | usuário                                                                |
| PATCH  | `/me`          | `{ name }`                         | usuário atualizado                                                     |
| POST   | `/me/password` | `{ currentPassword, newPassword }` | `{ token, user }` (sessões antigas invalidadas) · 400 `wrong_password` |

## Linhas e paradas (US05–US09) — públicas; com token, marcam `isFavorite`

| Método | Rota         | Parâmetros                                               | Descrição                                                                                                                                                                                        |
| ------ | ------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/lines`     | `q`, `serviceType`, `includeInactive`                    | lista/busca (número exato primeiro, sem acentos)                                                                                                                                                 |
| GET    | `/lines/:id` | —                                                        | detalhe: `shape` [[lat,lng]], `lengthM`, `durationMin`, `stops[]` com `nextArrival`                                                                                                              |
| GET    | `/stops`     | `q`, `sort=name\|distance\|lines`, `lat`, `lng`, `limit` | pontos de parada                                                                                                                                                                                 |
| GET    | `/stops/:id` | —                                                        | linhas da parada com `arrivals` (próximas 3), `timetable` do dia, `firstAtStop`/`lastAtStop` (RF68 — primeiro e último ônibus neste ponto, já somando os minutos até a parada) e `inMaintenance` |

## Favoritos, viagens e dashboard 🔒 (US11, US12)

| Método | Rota                    | Corpo/parâmetros         | Descrição                                                                                                                                |
| ------ | ----------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/me/favorites`         | —                        | linhas favoritas                                                                                                                         |
| PUT    | `/me/favorites/:lineId` | —                        | favorita (idempotente)                                                                                                                   |
| DELETE | `/me/favorites/:lineId` | —                        | remove (204)                                                                                                                             |
| GET    | `/me/dashboard`         | `lat`, `lng` (opcionais) | `{ favorites, nextDepartures, trips: { last30Days, total, mostUsedLine, recent }, unreadNotifications, alerts }` (só viagens realizadas) |

> **Sprint 2 — previsões:** `nextArrival`, `arrivals` e `nextDepartures` agora são `{ inMin, at, scheduledAt, delayMin, live, tripId }`:
> `at` já soma o atraso dos ônibus em circulação (`live: true`) e dos avisos de serviço ativos. `GET /stops/:id` traz
> também `offsets` (para o cálculo offline) e `alerts` por linha; `GET /lines` e `/lines/:id` trazem `rating`;
> `/lines/:id` traz `vehiclesCount` e `alerts`.

## Planejamento e tempo real (US15, US16, US26) — públicas

| Método | Rota                  | Parâmetros                                                                                                          | Descrição                                                                                                                                                                                |
| ------ | --------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/plan`               | `fromStopId` ou `fromLat`+`fromLng`(+`fromLabel`); `toStopId` ou `toLat`+`toLng`(+`toLabel`); `at` (ISO, até +24 h) | `{ from, to, at, options[] }`; cada opção: `departAt, arriveAt, durationMin, walkMin, waitMin, rideMin, transfers, walkM, tags[], legs[]` (trechos `walk`/`bus`, com `path` para o mapa) |
| GET    | `/lines/:id/vehicles` | `stopId` (opcional)                                                                                                 | ônibus em circulação `{ lat, lng, heading, delayMin, departedAt, nextStop, progress }`; com `stopId`, `stop.arrivals`                                                                    |
| GET    | `/service-alerts`     | —                                                                                                                   | avisos ativos/programados (atraso, desvio, suspensão)                                                                                                                                    |

## Viagens — histórico (US19) 🔒

| Método | Rota                     | Corpo/parâmetros                                                                      | Descrição                                                                                                                                                              |
| ------ | ------------------------ | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/me/trips`              | `limit`, `kind` (`planned`/`completed`), `from`/`to` (AAAA-MM-DD), `lineId`, `before` | `data` + `meta: { nextBefore, summary: { trips, planned, minutes, distance } }`                                                                                        |
| POST   | `/me/trips`              | `{ lineId, originStopId, destStopId }`                                                | viagem realizada (1 trecho)                                                                                                                                            |
| POST   | `/me/trips/planned`      | `{ legs: [{ lineId, originStopId, destStopId }] (1–3), walkMin }`                     | guarda uma opção do planejador                                                                                                                                         |
| POST   | `/me/trips/:id/complete` | —                                                                                     | planejada → realizada                                                                                                                                                  |
| POST   | `/me/trips/:id/outcome`  | `{ outcome: ok\|missed\|wrong_bus, distanceM? }`                                      | RF81 — resultado do embarque ao encerrar a viagem ativa; `ok` marca como realizada e grava a distância real (> 0); devolve a viagem + `pointsAwarded` (+1, máx. 3/dia) |
| DELETE | `/me/trips/:id`          | —                                                                                     | apaga (204)                                                                                                                                                            |

## Notificações e alertas 🔒 (US17, US18, US20)

| Método       | Rota                                          | Corpo/parâmetros                                                     | Descrição                                    |
| ------------ | --------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------- |
| GET          | `/me/notifications`                           | `unread`, `type`, `before`, `since`, `limit`                         | `{ items, unread }`                          |
| POST         | `/me/notifications/read`                      | `{ ids? , all? }`                                                    | marca como lidas → `{ unread }`              |
| DELETE       | `/me/notifications/:id` · `/me/notifications` | —                                                                    | apaga uma / limpa o histórico                |
| GET/PATCH    | `/me/notification-settings`                   | `{ delays?, serviceAlerts?, proximity? }`                            | preferências                                 |
| PUT/DELETE   | `/me/devices`                                 | `{ token, platform }` / `{ token }`                                  | aparelho para push (até 10 por conta)        |
| GET          | `/me/alerts`                                  | —                                                                    | alertas de proximidade com a próxima chegada |
| POST         | `/me/alerts`                                  | `{ lineId, stopId, minutesBefore (1–30), windowStart?, windowEnd? }` | cria (201) ou atualiza (200)                 |
| PATCH/DELETE | `/me/alerts/:id`                              | `{ minutesBefore?, active?, windowStart?, windowEnd? }`              | edita / apaga                                |

## Comunidade (US21–US25)

| Método     | Rota                      | Corpo/parâmetros                                      | Descrição                                                              |
| ---------- | ------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------- |
| GET        | `/lines/:id/ratings`      | `limit`, `before`                                     | `{ summary: { average, count, distribution }, mine, items }` (público) |
| PUT        | `/lines/:id/rating` 🔒    | `{ score (1–5), comment? (≤500) }`                    | avalia (uma por pessoa; de novo substitui)                             |
| DELETE     | `/lines/:id/rating` 🔒    | —                                                     | apaga a minha                                                          |
| POST       | `/reports` 🔒             | `{ lineId, stopId?, category, description? (≤1000) }` | 201 com `protocol` (US25); 409 repetida em 30 min; 429 acima de 10/h   |
| GET        | `/me/reports` 🔒          | —                                                     | minhas denúncias (com protocolo e status)                              |
| GET        | `/lines/:id/reports`      | `days` (1–90, padrão 7)                               | `{ total, summary[], items[] }` sem identificar autores                |
| PUT/DELETE | `/reports/:id/support` 🔒 | —                                                     | "também passei por isso"                                               |

Tipos de denúncia: `overcrowding`, `delay`, `vehicle`, `driver`, `cleanliness`, `safety`, `stop`, `other` (exige descrição).

## Compartilhamento (US29)

| Método | Rota                         | Corpo/parâmetros                                          | Descrição                                                    |
| ------ | ---------------------------- | --------------------------------------------------------- | ------------------------------------------------------------ |
| POST   | `/me/shares` 🔒              | `{ lat, lng, lineId?, destStopId?, durationMin (5–240) }` | 201 com `url` (só nesta resposta); até 5 ativos              |
| GET    | `/me/shares` 🔒              | —                                                         | compartilhamentos ativos                                     |
| PUT    | `/me/shares/:id/position` 🔒 | `{ lat, lng }`                                            | atualiza a posição (410 se terminou)                         |
| DELETE | `/me/shares/:id` 🔒          | —                                                         | encerra e apaga a posição                                    |
| GET    | `/api/v1/shares/:token`      | —                                                         | visão pública `{ name, active, position, expiresAt, route }` |
| GET    | `/s/:token`                  | —                                                         | página HTML para o contato (sem scripts, `noindex`)          |

Limite geral: 120 escritas por minuto por usuário (429).

## Somente desenvolvimento

| Rota                            | Descrição                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| `GET /dev/emails`               | caixa de e-mails (página HTML) quando `SMTP_URL` está vazio                          |
| `GET /api/v1/dev/emails`        | a mesma caixa em JSON (usada pelos testes E2E)                                       |
| `GET/POST /dev/simular`         | formulário para criar um aviso de atraso/desvio/suspensão e disparar as notificações |
| `POST /api/v1/dev/alerts`       | o mesmo em JSON: `{ lineCode, kind, extraDelayMin?, startsInMin?, durationMin? }`    |
| `POST /api/v1/dev/monitor/tick` | roda a verificação do monitor na hora                                                |

Só existem fora de produção e só respondem ao próprio computador (sem proxy, Host `localhost` e sem pedidos de outro site).

---

# Sprint 3 (v1.0.0)

Toda resposta traz o cabeçalho `X-Network-Version`: muda quando o admin altera linhas, paradas, horários ou
manutenções. O app compara com a versão guardada e recarrega os dados da rede (ADR-009).

## 2FA e sessões (US55, RF63)

| Método | Rota                            | Corpo                                                | Descrição                                                                                                                                        |
| ------ | ------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/auth/login`                   | `{ email, password }`                                | com 2FA ativo: `{ mfaRequired: true, mfaToken }` (5 min); admin sem 2FA: `{ mfaSetupRequired: true, mfaToken }` (token só para configurar o 2FA) |
| POST   | `/auth/mfa/verify`              | `{ mfaToken, code }` ou `{ mfaToken, recoveryCode }` | `{ token, user }` · 401 código inválido · 429 após 5 erros                                                                                       |
| GET    | `/me/mfa/status` 🔒             | —                                                    | `{ enabled, recoveryCodesLeft }`                                                                                                                 |
| POST   | `/me/mfa/setup` 🔒              | —                                                    | `{ secret, otpauthUrl, qrDataUrl }`                                                                                                              |
| POST   | `/me/mfa/enable` 🔒             | `{ code }`                                           | `{ recoveryCodes[10], session? }` (admin no primeiro acesso recebe a sessão)                                                                     |
| POST   | `/me/mfa/disable` 🔒            | `{ password, code }`                                 | 204 (admin não pode desligar)                                                                                                                    |
| POST   | `/me/mfa/recovery-codes` 🔒     | `{ password, code }`                                 | novos códigos (os antigos deixam de valer)                                                                                                       |
| GET    | `/me/sessions` 🔒               | —                                                    | aparelhos conectados (`current: true` na sessão atual)                                                                                           |
| DELETE | `/me/sessions/:id` 🔒           | —                                                    | encerra um aparelho                                                                                                                              |
| POST   | `/me/sessions/revoke-others` 🔒 | —                                                    | encerra todos os outros                                                                                                                          |

## Conta e personalização 🔒 (US39, US40, US43, US44, US54, US56, RF47, RF48, RF61, RF65)

| Método         | Rota                     | Descrição                                                                                                                        |
| -------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| GET/PATCH      | `/me/preferences`        | tema, unidade (km/mi), economia de dados, provedor de mapa, voz, horário do resumo diário — sincronizadas entre aparelhos (US54) |
| POST           | `/me/onboarded`          | marca o tutorial como visto (US56)                                                                                               |
| PATCH          | `/me/favorites/:lineId`  | `{ icon, color }` — estilo do favorito (RF47)                                                                                    |
| GET            | `/me/places/suggestions` | lugares recentes e frequentes (origens/destinos das viagens) (RF65)                                                              |
| GET/PUT/DELETE | `/me/emergency-contact`  | contato de emergência `{ name, phone }` (RF61)                                                                                   |

## Recursos do passageiro

| Método         | Rota                        | Descrição                                                                                                                                                    |
| -------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET            | `/fares`                    | tarifas vigentes por zona/tipo de serviço (US41)                                                                                                             |
| GET/POST       | `/me/cards` 🔒              | cartões de transporte; o número é guardado só como HMAC + 4 últimos dígitos; no app, o número é lido pela câmera (código de barras ou QR) ou digitado (US49) |
| GET/DELETE     | `/me/cards/:id` 🔒          | detalhe (saldo simulado, últimos 4 dígitos) / remover                                                                                                        |
| POST           | `/me/cards/:id/recharge` 🔒 | `{ amountCents }` — recarga simulada (sem pagamento real)                                                                                                    |
| GET/POST       | `/me/routes` 🔒             | rotas personalizadas (até 20, 2–15 paradas na ordem) (US52)                                                                                                  |
| GET/PUT/DELETE | `/me/routes/:id` 🔒         | detalhe/edição                                                                                                                                               |
| GET/POST       | `/me/suggestions` 🔒        | sugestões de melhoria (categoria, texto, linha/parada opcionais) (RF42, RF43)                                                                                |
| GET            | `/me/points` 🔒             | pontos, nível, conquistas e extrato (US57)                                                                                                                   |
| GET            | `/ranking`                  | `period=month\|all` — top 20 com nome abreviado (US57)                                                                                                       |
| GET            | `/pois`                     | `lat`, `lng`, `radius` (100–10.000 m, padrão 1500), `category` — lugares de interesse do mais perto ao mais longe (RF25)                                     |
| GET            | `/stops/:id/photos`         | fotos aprovadas do ponto                                                                                                                                     |
| POST           | `/stops/:id/photos` 🔒      | multipart `photo` (JPEG/PNG/WebP até 5 MB; redimensionada, EXIF removido; fica pendente de moderação) (US48, RF41)                                           |
| GET            | `/media/:file`              | arquivo da foto (só aprovadas, ou do próprio autor/admin)                                                                                                    |
| POST           | `/usage`                    | `{ kind: qr_scan\|voice_search, stopId? }` — métricas de uso                                                                                                 |
| GET            | `/p/:code`                  | link do QR do ponto: abre o app ou a página do ponto (US45)                                                                                                  |

## Painel administrativo 🔒 (US32, RQ-ADM-MOBILE — perfil `admin` + 2FA; demais usuários recebem 403)

Prefixo `/admin`. Toda escrita grava na auditoria (sem senhas, tokens, códigos ou números de cartão).

| Método               | Rota                                                                     | Descrição                                                                                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET                  | `/admin/overview`                                                        | KPIs do dia (usuários, viagens, denúncias abertas, fotos pendentes, ônibus em circulação)                                                                                                          |
| GET/POST             | `/admin/lines`                                                           | lista (busca, status, paginação) e criação com paradas e horários (US33)                                                                                                                           |
| GET/PUT/DELETE       | `/admin/lines/:id`                                                       | detalhe, edição, arquivamento (soft delete; favoritos são preservados)                                                                                                                             |
| GET                  | `/admin/lines/:id/impact`                                                | quantos favoritos/alertas/rotas usam a linha antes de arquivar                                                                                                                                     |
| GET/POST, PUT/DELETE | `/admin/stops`, `/admin/stops/:id`                                       | paradas (US33)                                                                                                                                                                                     |
| GET                  | `/admin/stops/:id/qr`, `/admin/stops/qr-sheet`                           | QR do ponto (PNG/SVG) e folha para impressão (US45)                                                                                                                                                |
| POST                 | `/admin/import/csv`                                                      | `?dryRun=1\|0` (padrão 1), multipart com os campos `paradas`, `linhas`, `linha_paradas` (ao menos um, 2 MB cada) — resumo e erros por linha; `dryRun=0` grava numa transação (US34, `docs/CSV.md`) |
| GET                  | `/admin/import/templates/:file`                                          | modelos CSV                                                                                                                                                                                        |
| GET/POST, PUT/DELETE | `/admin/maintenance`, `/admin/maintenance/:id`                           | manutenções programadas (desvio/suspensão) que avisam quem usa a linha (US38)                                                                                                                      |
| GET/POST             | `/admin/announcements`                                                   | comunicados para todos, por linha ou por região (US37, RF75)                                                                                                                                       |
| POST                 | `/admin/announcements/preview`                                           | quantas pessoas vão receber                                                                                                                                                                        |
| GET                  | `/admin/reports/usage`, `/admin/reports/ratings`                         | relatórios por período, com exportação CSV (US35, US36, RF37)                                                                                                                                      |
| GET/PATCH            | `/admin/moderation/reports[/:id]`, `/photos[/:id]`, `/suggestions[/:id]` | moderação (denúncias, fotos, sugestões)                                                                                                                                                            |
| GET/POST, PUT        | `/admin/fares`, `/admin/fares/:id`                                       | zonas tarifárias (código, nome, tarifa em centavos) (US41)                                                                                                                                         |
| GET                  | `/admin/audit`                                                           | log de auditoria filtrável (RF63)                                                                                                                                                                  |
