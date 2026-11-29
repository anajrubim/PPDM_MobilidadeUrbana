# Verificação independente — Sprint 3 (v1.0.0)

Conferência feita por um revisor que não participou da implementação, só com o plano (`PLANO-SPRINT-03.md`, seções 6, 7 e 11) e o repositório.
Para cada item da matriz (seção 6): implementação (arquivo principal), teste automatizado (backend Vitest,
app Jest ou E2E Playwright — procurado pelo comportamento, não só pelo ID) e documentação.

Legenda da situação: **ok** = implementado, testado e documentado · **corrigido** = faltava teste, documentação ou
um trecho pequeno da especificação, que foram feitos nesta verificação · **lacuna** = ficou em aberto (ver fim).
"manual" = depende de câmera, microfone ou sensor reais: fica no roteiro manual do aparelho (CHECKLIST-CELULAR, Etapa H).

Caminhos: `be/` = `backend/`, `mo/` = `mobile/src/`, `e2e/` = `e2e/tests/`.

## 6.1 Backlog

| ID | Requisito | Implementação (arquivo) | Teste automatizado | Documentação | Situação |
|---|---|---|---|---|---|
| US32 | Admin faz login em painel próprio | `be/src/lib/auth.ts` (`requireAdmin`), `be/src/modules/admin/index.ts`, `mo/app/admin/_layout.tsx`, `mo/app/admin/login.tsx`, `mo/app/admin/index.tsx` | `be/test/admin-auth.test.ts`, `be/test/admin-reports.test.ts` (visão geral), `e2e/sprint3-admin.spec.ts` (login + 2FA, acesso negado, KPIs) | ADMIN.md, API.md, ADR-005 | ok |
| US33 | Admin cadastra, edita e exclui linhas | `be/src/modules/admin/lines.ts`, `mo/app/admin/lines/*`, `mo/components/admin/RouteEditor.tsx`, `mo/app/admin/stops/index.tsx` | `be/test/admin-lines.test.ts`, `mo/lib/__tests__/sprint3.test.ts` (B-04), `e2e/sprint3-admin.spec.ts` | ADMIN.md, API.md, ADR-008 | ok |
| US34 | Admin importa linhas via CSV | `be/src/modules/admin/csv-import.ts`, `mo/app/admin/import.tsx`, `docs/csv-modelos/` | `be/test/admin-import.test.ts`, `e2e/sprint3-admin.spec.ts` | CSV.md, ADMIN.md, API.md (linha do endpoint **corrigida**: campos `paradas`/`linhas`/`linha_paradas`, `dryRun=1\|0`) | corrigido (doc) |
| US35 | Admin vê relatórios de uso | `be/src/modules/admin/reports.ts`, `be/src/lib/usage.ts`, `mo/app/admin/reports.tsx`, `mo/components/admin/charts/*` | `be/test/admin-reports.test.ts`, `be/test/passenger.test.ts` (/usage), `be/test/verificacao.test.ts` (**novo**: eventos `line_search`/`line_view`/`stop_view`/`login` gravados pelas rotas), `e2e/sprint3-admin.spec.ts` | ADMIN.md, API.md | corrigido (teste) |
| US36 | Admin exporta relatórios | `be/src/modules/admin/reports.ts` (CSV `;` + BOM + proteção de fórmula), `mo/lib/admin-files.ts` | `be/test/admin-reports.test.ts`, `mo/lib/__tests__/sprint3.test.ts` (nome do arquivo), `e2e/sprint3-admin.spec.ts` | ADMIN.md, API.md | ok |
| US37 | Admin envia comunicados em massa | `be/src/modules/admin/operations.ts`, `mo/app/admin/announcements.tsx` | `be/test/admin-operations.test.ts`, `e2e/sprint3-admin.spec.ts` | ADMIN.md, API.md | ok |
| US38 | Admin define períodos de manutenção | `be/src/modules/admin/operations.ts`, `be/src/modules/realtime/service-alerts.ts`, `mo/app/admin/maintenance.tsx` | `be/test/admin-operations.test.ts`, `be/test/passenger.test.ts` (planejador e monitor), `e2e/sprint3-admin.spec.ts` | ADMIN.md, API.md, ADR-008 | ok |
| US39 | Tema claro/escuro | `mo/lib/theme.ts` (`lightTheme`, `darkTheme`, `ThemeProvider`), `mo/components/map/html.ts` | `mo/lib/__tests__/verificacao.test.tsx` (**novo**: cores do plano, contraste AA, `applyTheme`, `ThemeProvider` com "system"), `e2e/sprint3-app.spec.ts` | GUIA, API.md (/me/preferences) | corrigido (teste + contraste do `textFaint` claro) |
| US40 | km/milhas | `mo/lib/geo.ts` (`formatDistance`, `setDistanceUnits`), `mo/lib/preferences.tsx` | `mo/lib/__tests__/verificacao.test.tsx` (**novo**: pés/milhas e unidade padrão), `e2e/sprint3-app.spec.ts` | GUIA, API.md | corrigido (teste) |
| US41 | Zona tarifária e custo | `be/src/modules/fares/fares.ts`, `be/src/modules/planner/*`, `mo/app/plan.tsx`, `mo/app/admin/fares.tsx` | `be/test/passenger.test.ts`, `be/test/sprint3.unit.test.ts`, `be/test/admin-operations.test.ts`, `mo/lib/__tests__/sprint3.test.ts`, `e2e/*` | ADR-011, API.md (linha de `/admin/fares` **corrigida**), ADMIN.md | corrigido (doc) |
| US42 | Filtro por tipo de serviço | `mo/app/(tabs)/lines.tsx`, `mo/app/stops/[id].tsx`, `mo/lib/offline.ts` (`filterByServiceType`, **extraído** do código das duas telas) | `be/test/transit.test.ts` (`serviceType`), `mo/lib/__tests__/verificacao.test.tsx` (**novo**: tipos combináveis + favoritas), `e2e/sprint3-app.spec.ts` | API.md | corrigido (teste) |
| US43 | Economia de dados | `mo/lib/data-saver.ts`, `mo/components/map/providers.ts` (`DATA_SAVER_MAX_ZOOM`), `mo/app/(tabs)/home.tsx` | `mo/lib/__tests__/sprint3.test.ts`, `e2e/sprint3-app.spec.ts` | GUIA, `docs/sprint3/DESEMPENHO.md` | ok |
| US44 | Provedor de mapa | `mo/components/map/providers.ts`, `mo/components/map/html.ts`, `mo/app/preferences.tsx` | `mo/lib/__tests__/verificacao.test.tsx` (**novo**: lista sem chave, "Automático", reserva OSM→Esri, cache por provedor, cores escuras) | GUIA, API.md | corrigido (teste) |
| US45 | QR Code no ponto | `mo/app/scan.tsx`, `mo/lib/qr.ts`, `mo/app/p/[code].tsx`, `be/src/modules/admin/qr.ts` | `be/test/admin-qr.test.ts`, `mo/lib/__tests__/sprint3.test.ts` (`parseStopQr`), `e2e/*` (link /p e QR no painel); leitura pela câmera: manual | API.md, ADMIN.md | ok |
| US46 | Busca por voz | `mo/lib/voice.ts`, `mo/components/VoiceButton.tsx` (Linhas, Paradas, PlacePicker) | `mo/lib/__tests__/verificacao.test.tsx` (**novo**: `parseVoiceCommand` e disponibilidade por plataforma); microfone real: manual | GUIA, ADR-007 | corrigido (teste) |
| US47 | Brilho automático | `mo/lib/brightness.ts`, `mo/components/map/brightness-hook.ts` | `mo/lib/__tests__/verificacao.test.tsx` (**novo**: lux→brilho, intervalo de 2 s, histerese, só Android); sensor real: manual | GUIA, ADR-007 | corrigido (teste) |
| US48 | Fotografar ponto | `be/src/modules/media/photos.ts`, `mo/components/StopPhotos.tsx`, `mo/lib/photos.ts` | `be/test/photos.test.ts`, `be/test/admin-moderation.test.ts`, `mo/lib/__tests__/sprint3.test.ts`; câmera real: manual | API.md, BACKUP.md | ok |
| US49 | Código de barras do cartão | `be/src/modules/cards/routes.ts`, `mo/app/cards/*`, `mo/lib/cards.ts` | `be/test/cards.test.ts`, `mo/lib/__tests__/sprint3.test.ts`, `e2e/sprint3-app.spec.ts`; leitura pela câmera: manual | API.md | ok |
| US50 | Validar ônibus via GPS | `mo/lib/active-trip.ts`, `mo/app/trip/active.tsx` | `mo/lib/__tests__/active-trip.test.ts`, `e2e/sprint3-app.spec.ts` | ADR-010, GUIA | ok |
| US51 | Aviso perto do destino | `mo/lib/active-trip.ts` (`get_off_soon`), `mo/app/trip/active.tsx` | `mo/lib/__tests__/active-trip.test.ts`; vibração/notificação real: manual | ADR-010 | ok |
| US52 | Rota personalizada | `be/src/modules/routes/custom-routes.ts`, `mo/app/routes/*`, `mo/lib/custom-routes.ts` | `be/test/passenger.test.ts`, `mo/lib/__tests__/sprint3.test.ts`, `e2e/sprint3-app.spec.ts` | API.md | ok |
| US53 | Recalcular ao sair do trajeto | `mo/lib/active-trip.ts` (`off_route`), `mo/app/trip/active.tsx` | `mo/lib/__tests__/active-trip.test.ts` (fora do trajeto, recálculo) | ADR-010 | ok |
| US54 | Sincronizar entre aparelhos | `be/src/modules/me/account.ts` (preferências), `be/src/modules/auth/sessions.ts`, `mo/lib/sync-queue.ts`, `mo/lib/preferences.tsx` | `be/test/account.test.ts`, `be/test/mfa.test.ts` (sessões), `mo/lib/__tests__/sprint3.test.ts` + `verificacao.test.tsx` (**novo**: descarte de 4xx, parada sem rede, reenvio sem duplicar), `e2e/sprint3-app.spec.ts` | API.md, ADR-009 | corrigido (teste) |
| US55 | 2FA | `be/src/lib/totp.ts`, `be/src/modules/auth/mfa.ts`, `mo/app/security.tsx`, `mo/app/login-mfa.tsx`, `mo/lib/mfa-flow.ts` | `be/test/mfa.test.ts`, `be/test/sprint3.unit.test.ts`, `be/test/admin-auth.test.ts`, `mo/lib/__tests__/verificacao.test.tsx` (**novo**: `continueLogin`), `e2e/*` | API.md, ADMIN.md, ADR-006 | corrigido (teste) |
| US56 | Tutorial inicial | `mo/app/onboarding.tsx`, `mo/lib/onboarding.ts`, `be/src/modules/me/account.ts` (`/me/onboarded`) | `be/test/account.test.ts`, `mo/lib/__tests__/sprint3.test.ts`, `e2e/sprint3-app.spec.ts` | API.md, GUIA | ok |
| US57 | Pontos por contribuição | `be/src/modules/gamification/rules.ts`, `mo/app/points.tsx` | `be/test/passenger.test.ts`, `be/test/admin-moderation.test.ts`, `mo/lib/__tests__/sprint3.test.ts`, `e2e/*` | API.md (`/ranking` **corrigido**: `period=month\|all`) | corrigido (doc) |

## 6.2 Requisito do PO

| ID | Requisito | Implementação (arquivo) | Teste automatizado | Documentação | Situação |
|---|---|---|---|---|---|
| RQ-ADM-MOBILE | Painel admin no celular | `mo/components/admin/AdminShell.tsx` (`navModeFor`), `DataList.tsx`, `Confirm.tsx`, `mo/app/admin/more.tsx` | `mo/lib/__tests__/sprint3.test.ts` (navegação por largura), `mo/components/__tests__/admin-ui.test.tsx`, `e2e/sprint3-admin.spec.ts` (barra lateral / gaveta / barra inferior, tabela vs. cartões); prints nos 3 tamanhos e roteiro no APK: Etapa H | ADMIN.md, ADR-005 | ok |

## 6.3 RFs sem história

| ID | Requisito | Implementação (arquivo) | Teste automatizado | Documentação | Situação |
|---|---|---|---|---|---|
| RF25 | Pontos de interesse próximos | `be/src/modules/places/routes.ts`, `mo/app/places.tsx` | `be/test/passenger.test.ts`, `e2e/sprint3-app.spec.ts` | API.md (`GET /pois` **acrescentado**), GUIA (**corrigido**: Lugares = RF25) | corrigido (doc) |
| RF27 | Aproximação de ônibus de linha favorita | `mo/app/lines/[id]/index.tsx` (atalho → `/alerts/new?lineId=`), `be/src/modules/realtime/proximity-routes.ts` | `mo/components/__tests__/telas-verificacao.test.tsx` (**novo**: atalho só na favorita e abre o alerta com a linha), `be/test/notifications.test.ts` (US18) | GUIA | corrigido (teste) |
| RF37 | Gráficos de desempenho por avaliações | `be/src/modules/admin/reports.ts` (`/reports/ratings`), `mo/components/admin/charts/*` | `be/test/admin-reports.test.ts`, `mo/lib/__tests__/sprint3.test.ts` (escalas), `e2e/sprint3-admin.spec.ts` | ADMIN.md, API.md | ok |
| RF41 | Ponto danificado com foto | `be/src/modules/media/photos.ts` (`kind=damage` → denúncia) | `be/test/photos.test.ts`, `be/test/admin-moderation.test.ts` | API.md | ok |
| RF42 | Confirmação de denúncia/sugestão | `be/src/modules/suggestions/routes.ts` (protocolo + notificação), `mo/app/suggestions.tsx` | `be/test/passenger.test.ts`, `be/test/community.test.ts`, `e2e/sprint3-app.spec.ts` | API.md | ok |
| RF43 | Sugestão de melhoria | `be/src/modules/suggestions/routes.ts`, `be/src/modules/admin/moderation.ts` | `be/test/passenger.test.ts`, `be/test/admin-moderation.test.ts`, `e2e/*` | API.md, ADMIN.md | ok |
| RF47 | Ícone/cor das favoritas | `be/src/modules/me/account.ts` (`PATCH /me/favorites/:lineId`), `mo/app/lines/[id]/style.tsx`, `mo/lib/favorites.ts` | `be/test/account.test.ts`, `mo/components/__tests__/admin-ui.test.tsx`, `mo/lib/__tests__/sprint3.test.ts`, `e2e/sprint3-app.spec.ts` (título do teste **corrigido** de "US53" para "RF47") | API.md | corrigido (rótulo do E2E) |
| RF48 | Horário do resumo diário | `be/src/modules/realtime/monitor.ts`, `mo/app/preferences.tsx` | `be/test/passenger.test.ts` (resumo diário), `be/test/account.test.ts`, `e2e/sprint3-app.spec.ts` | API.md, NOTIFICACOES.md | ok |
| RF61 | Contato de emergência | `be/src/modules/me/account.ts`, `mo/app/emergency.tsx`, `mo/lib/emergency.ts`, botão em `mo/app/trip/active.tsx` e `share.tsx` | `be/test/account.test.ts`, `mo/lib/__tests__/sprint3.test.ts`, `e2e/sprint3-app.spec.ts` (título **corrigido** de "US51" para "RF61") | API.md | corrigido (rótulo do E2E) |
| RF62 | Text-to-Speech | `mo/lib/tts.ts`, `SpeakButton` em `mo/components/ui.tsx` (avisos), `mo/app/stops/[id].tsx`, `mo/app/trip/active.tsx`, **`mo/app/live/[lineId].tsx` (botão "ouvir" na contagem — faltava)** | `mo/lib/__tests__/verificacao.test.tsx` (**novo**: frase, pt-BR, texto vazio, erro do mecanismo), `mo/components/__tests__/telas-verificacao.test.tsx` (**novo**: botão no "Ao vivo"); voz real: manual | GUIA, ADR-007 | corrigido (código + teste) |
| RF63 | Auditoria | `be/src/lib/audit.ts`, `be/src/modules/admin/*` (`/admin/audit`), `mo/app/admin/audit.tsx` | `be/test/sprint3.unit.test.ts`, `be/test/admin-moderation.test.ts`, `be/test/mfa.test.ts`, `e2e/sprint3-admin.spec.ts` | ADMIN.md, API.md | ok |
| RF65 | Origem/destino pelo histórico | `be/src/modules/me/account.ts` (`/me/places/suggestions`), `mo/components/PlacePicker.tsx` | `be/test/account.test.ts` | API.md | ok |
| RF68 | Primeiro/último ônibus | `be/src/modules/transit/routes.ts` (`firstLastAtStop`, `firstAtStop`/`lastAtStop`), `mo/app/lines/[id]/index.tsx`, `mo/app/stops/[id].tsx` | `be/test/verificacao.test.ts` (**novo**: soma do offset e virada da meia-noite), `mo/components/__tests__/telas-verificacao.test.tsx` (**novo**), `e2e/sprint3-app.spec.ts` | API.md (campos **acrescentados** em `GET /stops/:id`) | corrigido (teste + doc) |
| RF75 | Nova linha na região | `be/src/modules/admin/common.ts`, `be/src/modules/admin/lines.ts`, `be/src/modules/admin/csv-import.ts` | `be/test/admin-lines.test.ts` (criação pelo formulário); pela importação CSV não há teste específico | API.md, ADMIN.md | ok |
| RF77 | Economia de tempo/dinheiro | `be/src/modules/fares/fares.ts` (`savingsVsCar`), card no `mo/app/(tabs)/home.tsx` | `be/test/passenger.test.ts`, `be/test/sprint3.unit.test.ts` | ADR-011 | ok |
| RF81 | Embarque bem/mal-sucedido | `be/src/modules/me/routes.ts` (`POST /me/trips/:id/outcome`), `mo/app/trip/active.tsx` | `be/test/verificacao.test.ts` (**novo**: `ok` → realizada com distância real e +1 ponto; `missed`/`wrong_bus`; validação; 404/401) | API.md (endpoint **acrescentado** — faltava), ADR-010 | corrigido (teste + doc) |
| — | Moderação (denúncias, fotos, sugestões) | `be/src/modules/admin/moderation.ts`, `mo/app/admin/moderation.tsx` | `be/test/admin-moderation.test.ts`, `e2e/sprint3-admin.spec.ts` | ADMIN.md, API.md | ok |

## Fundação (Etapa A) conferida junto

| ID | Requisito | Implementação (arquivo) | Teste automatizado | Documentação | Situação |
|---|---|---|---|---|---|
| A-04 | Recarregar a rede após escrita (todas as instâncias) | `be/src/modules/transit/network.ts` (`reload`, `X-Network-Version`), `be/src/modules/transit/network-listener.ts`, `mo/lib/network-version.ts` | `be/test/admin-lines.test.ts`, `be/test/passenger.test.ts`, `mo/lib/__tests__/sprint3.test.ts`, `be/test/verificacao.test.ts` (**novo**: `NOTIFY` de outra instância recarrega; o da própria é ignorado) | ADR-008 | corrigido (teste) |

## 6.4 Pendências da Sprint 2

| ID | Requisito | Implementação (arquivo) | Teste automatizado | Documentação | Situação |
|---|---|---|---|---|---|
| P1 | APK nunca compilado no Windows | `mobile/android/`, `ANDROID-WINDOWS.bat`, `scripts/android.mjs` | manual (H-01) | ANDROID.md (ainda cita `mobilidade-urbana-sprint02.apk`) | lacuna (Etapa H em andamento) |
| P2 | Push com app fechado (Firebase) | — (decisão do início: sem Firebase) | — | ADR-003, NOTIFICACOES.md | ok (opcional, não adotado) |
| P3 | Arquivos temporários no PC | — | manual (H-12) | — | lacuna (Etapa H em andamento) |

## Lacunas encontradas e o que foi feito

**Testes que faltavam (escritos agora):**
- `backend/test/verificacao.test.ts` — 10 testes: RF81 (5), RF68 (2), A-04 LISTEN/NOTIFY (1), C-03 eventos de uso (2).
- `mobile/src/lib/__tests__/verificacao.test.tsx` — 31 testes: US39, US40, US42, US44, RF62, US46, US47, ADR-007 (capacidades), US55 (`mfa-flow`), US54 (`sync-queue`).
- `mobile/src/components/__tests__/telas-verificacao.test.tsx` — 4 testes de tela: RF27, RF68 (linha e ponto), RF62 ("Ao vivo").

**Código corrigido:**
- `mobile/src/lib/theme.ts:66` — `textFaint` do tema claro `#7A8794` → `#66727E`. O teste de contraste mostrou 3,4:1 sobre o fundo
  (usado em legendas `caption` de 11 px e em placeholders), abaixo do AA (4,5:1) exigido em A-05 e na seção 11. Agora 4,6:1 (fundo) e 4,9:1 (branco).
- `mobile/src/app/live/[lineId].tsx:113-118` — botão "ouvir" na contagem do "Ao vivo" (E-07 pedia previsões da parada, avisos **e** contagem do "Ao vivo"; faltava este último).
- `mobile/src/lib/offline.ts` — `filterByServiceType` (US42) extraído das telas `(tabs)/lines.tsx` e `stops/[id].tsx` para ser testável; mesmo comportamento.

**Documentação corrigida:**
- `docs/API.md`: acrescentados `POST /me/trips/:id/outcome` (RF81), `GET /pois` (RF25) e os campos `firstAtStop`/`lastAtStop` (RF68);
  corrigidos `POST /admin/import/csv` (campos e `dryRun` reais), `GET /ranking` (`period=month|all`, não "semanal") e `/admin/fares` (zonas, sem "vigência").
- `docs/GUIA-DO-PROJETO.md`: a tela Lugares é RF25 (estava RF65).
- `e2e/tests/sprint3-app.spec.ts`: títulos de dois testes com ID errado (contato de emergência = RF61, estilo da favorita = RF47). Só o texto do título mudou; o E2E não foi executado nesta verificação.

**Em aberto (não corrigido aqui):**
- Etapa H ainda em andamento: `docs/SPRINT-03.md` (o README já aponta para ele), `docs/sprint3/VERIFICACAO.md` (citado em `theme.ts`) e o CHECKLIST-CELULAR ainda não existem; APK 1.0.0 (P1) e limpeza de temporários (P3) pendentes.
- Comportamento só no aparelho (câmera para QR/cartão/foto, microfone, sensor de luz, vibração e notificação local do aviso de descida): manual.
- RF27: o atalho só aparece quando a linha está em operação naquele momento (fica dentro do bloco de "ônibus ao vivo"); o plano não exige isso. É uma restrição pequena, registrada aqui e não alterada.
- RF81: `missed`/`wrong_bus` gravam o resultado mas mantêm a viagem como planejada (só `ok` vira realizada). O plano diz "viagem vira `completed`" sem distinguir os casos e o ADR-010 também não trata isso; vale a confirmação do PO.
- RF75 pela importação CSV usa a mesma função da criação pelo formulário (`admin/common.ts`), mas não tem teste próprio.

**Comandos executados (todos passaram):** backend `npx tsc --noEmit && npx eslint src test` e
`npx vitest run test/verificacao.test.ts` (no `dmr_test_b`); mobile `npx tsc --noEmit && npx eslint src --max-warnings=0 && npx jest`
(13 suítes, 229 testes).
