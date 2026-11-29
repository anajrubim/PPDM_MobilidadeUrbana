# Sprint 3 — entrega e rastreabilidade (versão 1.0.0)

**Objetivo da sprint:** fechar o produto. Do lado da prefeitura, um painel administrativo seguro (2FA) que funciona
também no celular, para manter a rede, avisar os passageiros e acompanhar o uso. Do lado do passageiro, um app
personalizável e sincronizado entre aparelhos, com custo da viagem, economia de dados, QR Code, voz, fotos, cartão de
transporte, viagem ativa por GPS, rotas personalizadas e pontos por contribuição.

**Total:** 26 user stories (US32–US57) + requisito do PO (RQ-ADM-MOBILE) + 16 RFs sem história + moderação +
pendências da Sprint 2. Todas implementadas; as ressalvas estão no fim.

Detalhe item a item (arquivo de implementação, teste e documentação de cada requisito):
[sprint3/VERIFICACAO-INDEPENDENTE.md](sprint3/VERIFICACAO-INDEPENDENTE.md).

## User stories

| ID            | User story                         | Implementação principal                                                                                                          | Testes automatizados                                          | Status |
| ------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | :----: |
| US32          | Login do admin em painel próprio   | `mobile/src/app/admin/login.tsx`, `backend/src/lib/auth.ts` (`requireAdmin`)                                                     | `admin-auth.test.ts` (401/403/2FA nas 34 rotas), E2E admin    |   ✅   |
| US33          | Cadastrar, editar e excluir linhas | `backend/src/modules/admin/lines.ts`, `admin/lines/*`                                                                            | `admin-lines.test.ts`, E2E                                    |   ✅   |
| US34          | Importar linhas por CSV            | `backend/src/modules/admin/csv-import.ts`, `admin/import.tsx`, `docs/CSV.md`                                                     | `admin-import.test.ts`, E2E                                   |   ✅   |
| US35          | Relatórios de uso                  | `admin/reports.ts`, `admin/reports.tsx`                                                                                          | `admin-reports.test.ts`, `verificacao.test.ts`, E2E           |   ✅   |
| US36          | Exportar relatórios                | CSV seguro contra fórmulas (`csvCell`)                                                                                           | `admin-reports.test.ts`, E2E (download)                       |   ✅   |
| US37          | Comunicados em massa               | `admin/operations.ts`, `admin/announcements.tsx`                                                                                 | `admin-operations.test.ts`, E2E                               |   ✅   |
| US38          | Períodos de manutenção             | `admin/operations.ts`, planejador e linhas                                                                                       | `admin-operations.test.ts`, `passenger.test.ts`, E2E          |   ✅   |
| US39          | Tema claro/escuro                  | `mobile/src/lib/theme.ts`, `preferences.tsx`                                                                                     | `verificacao.test.tsx` (contraste AA), E2E                    |   ✅   |
| US40          | km/milhas                          | `lib/format.ts`, preferências                                                                                                    | `verificacao.test.tsx`, E2E                                   |   ✅   |
| US41          | Zona tarifária e custo             | `backend/src/modules/fares`, `plan.tsx` ([ADR-011](adr/ADR-011-regra-tarifaria.md))                                              | `passenger.test.ts`, `sprint3.unit.test.ts`, E2E              |   ✅   |
| US42          | Filtro por tipo de serviço         | `lib/offline.ts` (`filterByServiceType`), aba Linhas                                                                             | `verificacao.test.tsx`, E2E                                   |   ✅   |
| US43          | Economia de dados                  | `lib/data-saver.ts`                                                                                                              | `sprint3.test.ts`, E2E, medição RNF7                          |   ✅   |
| US44          | Provedor de mapa                   | `components/map/providers.ts`                                                                                                    | `verificacao.test.tsx`                                        |   ✅   |
| US45          | QR Code no ponto                   | `admin/qr.ts`, `scan.tsx`, `p/[code].tsx`                                                                                        | `admin-qr.test.ts`, `sprint3.test.ts`, E2E                    |  ✅ ¹  |
| US46          | Busca por voz                      | `lib/voice.ts`, `VoiceButton.tsx`                                                                                                | `verificacao.test.tsx` (interpretação)                        |  ✅ ¹  |
| US47          | Brilho automático                  | `lib/brightness.ts`, `map/brightness-hook.ts`                                                                                    | `verificacao.test.tsx` (lógica)                               |  ✅ ¹  |
| US48          | Fotografar ponto                   | `modules/media/photos.ts`, `StopPhotos.tsx`                                                                                      | `photos.test.ts` (EXIF removido, limites, acesso)             |  ✅ ¹  |
| US49          | Código de barras do cartão         | `modules/cards`, `cards/*` (lê código de barras ou QR)                                                                           | `cards.test.ts` (só HMAC + 4 dígitos), `sprint3.test.ts`, E2E |  ✅ ¹  |
| US50          | Validar ônibus por GPS             | `lib/active-trip.ts` ([ADR-010](adr/ADR-010-viagem-ativa.md))                                                                    | `active-trip.test.ts`, E2E                                    |  ✅ ¹  |
| US51          | Aviso perto do destino             | `lib/active-trip.ts`                                                                                                             | `active-trip.test.ts`, E2E                                    |   ✅   |
| US52          | Rota personalizada                 | `modules/routes`, `routes/*`                                                                                                     | `passenger.test.ts`, `sprint3.test.ts`, E2E                   |   ✅   |
| US53          | Recalcular ao sair do trajeto      | `lib/active-trip.ts` (3 leituras / 30 s)                                                                                         | `active-trip.test.ts`, E2E                                    |   ✅   |
| US54          | Sincronizar entre aparelhos        | `me/account.ts` (último a gravar vence por campo), `sync-queue.ts` ([ADR-009](adr/ADR-009-sincronizacao.md))                     | `account.test.ts`, `verificacao.test.tsx`                     |   ✅   |
| US55          | 2FA                                | `lib/totp.ts`, `lib/secret-box.ts`, `auth/mfa.ts` ([ADR-006](adr/ADR-006-2fa-totp.md))                                           | `mfa.test.ts`, `sprint3.unit.test.ts` (vetores RFC 6238), E2E |   ✅   |
| US56          | Tutorial inicial                   | `onboarding.tsx`                                                                                                                 | `account.test.ts`, `sprint3.test.ts`, E2E                     |   ✅   |
| US57          | Pontos por contribuição            | `modules/gamification`, `points.tsx`                                                                                             | `passenger.test.ts`, `admin-moderation.test.ts`, E2E          |   ✅   |
| RQ-ADM-MOBILE | Painel admin no celular            | `components/admin/AdminShell.tsx` (abas no celular, barra lateral no computador) ([ADR-005](adr/ADR-005-painel-admin-no-app.md)) | E2E nos projetos Pixel 7 e iPhone 13; prints em 3 tamanhos    |   ✅   |

¹ A parte que depende do aparelho real (câmera, microfone, sensor de luz, GPS em movimento) não roda em teste
automatizado: está no roteiro manual [sprint3/CHECKLIST-CELULAR.md](sprint3/CHECKLIST-CELULAR.md). A lógica em volta
(interpretação do QR e da fala, regra do brilho, máquina de estados da viagem) tem testes unitários.

## RFs sem história, moderação e pendências

| ID          | Requisito                               | Onde                                                  | Testes                                                                           | Status |
| ----------- | --------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------- | :----: |
| RF25        | Pontos de interesse próximos            | `modules/places`, `places.tsx`                        | `passenger.test.ts`, E2E                                                         |   ✅   |
| RF27        | Aproximação de ônibus de favorita       | `lines/[id]/index.tsx` (atalho de alerta)             | `telas-verificacao.test.tsx`                                                     |   ✅   |
| RF37        | Gráficos por avaliações                 | `admin/reports.tsx`, `components/admin/charts`        | `admin-reports.test.ts`, `sprint3.test.ts`                                       |   ✅   |
| RF41        | Ponto danificado com foto               | `photos.ts` + denúncia                                | `photos.test.ts`                                                                 |   ✅   |
| RF42 / RF43 | Confirmação e sugestão de melhoria      | `modules/suggestions`, `suggestions.tsx`              | `passenger.test.ts`, E2E                                                         |   ✅   |
| RF47        | Ícone/cor das favoritas                 | `lines/[id]/style.tsx`, `PATCH /me/favorites/:id`     | `account.test.ts`, `admin-ui.test.tsx`, E2E                                      |   ✅   |
| RF48        | Horário do resumo diário                | `realtime/monitor.ts`, preferências                   | `passenger.test.ts`                                                              |   ✅   |
| RF61        | Contato de emergência                   | `emergency.tsx`, `me/account.ts`                      | `account.test.ts`, E2E                                                           |   ✅   |
| RF62        | Text-to-Speech                          | `lib/tts.ts`, `SpeakButton`                           | `verificacao.test.tsx`, `telas-verificacao.test.tsx`                             |   ✅   |
| RF63        | Auditoria                               | `lib/audit.ts`, `admin/audit.tsx`                     | `sprint3.unit.test.ts`, `admin-moderation.test.ts`, `mfa.test.ts` (sem segredos) |   ✅   |
| RF65        | Origem/destino pelo histórico           | `PlacePicker` (recentes e frequentes)                 | `account.test.ts`                                                                |   ✅   |
| RF68        | Primeiro/último ônibus                  | `transit/routes.ts`, `stops/[id].tsx`                 | `verificacao.test.ts`, `telas-verificacao.test.tsx`, E2E                         |   ✅   |
| RF75        | Nova linha na região                    | comunicado por região                                 | `admin-lines.test.ts`, `admin-operations.test.ts`                                |   ✅   |
| RF77        | Economia de tempo/dinheiro              | card no Início, `savingsVsCar`                        | `passenger.test.ts`, `sprint3.unit.test.ts`                                      |   ✅   |
| RF81        | Embarque bem/mal-sucedido               | `POST /me/trips/:id/outcome`, fim da viagem ativa     | `verificacao.test.ts`, `admin-reports.test.ts`                                   |   ✅   |
| —           | Moderação (denúncias, fotos, sugestões) | `admin/moderation.ts`, `admin/moderation.tsx`         | `admin-moderation.test.ts`, E2E                                                  |   ✅   |
| P1          | APK compilado no Windows                | `mobile/android` regenerado (1.0.0, permissões novas) | —                                                                                |  ⏳ ²  |
| P2          | Push com app fechado (Firebase)         | opcional, não usado (decisão da 0-00)                 | —                                                                                |   —    |
| P3          | Arquivos temporários no PC              | —                                                     | —                                                                                |  ⏳ ²  |

² Dependem do computador Windows do time, que estava desligado no fim da sprint: veja [sprint3/VERIFICACAO.md](sprint3/VERIFICACAO.md).

## Números (antes → depois)

|                           | Sprint 2            | Sprint 3                                                 |
| ------------------------- | ------------------- | -------------------------------------------------------- |
| Testes da API             | 162                 | **538** (todas as 34 rotas `/admin` com 401, 403 e 2FA)  |
| Cobertura da API (linhas) | 95 % (código menor) | **92,8 %** (limite no CI subiu para 90 %)                |
| Testes do app             | 52                  | **229**                                                  |
| E2E (Playwright)          | 33 em 1 projeto     | **81 × 3 projetos** (desktop, Pixel 7, iPhone 13/WebKit) |
| Telas (arquivos de rota)  | 26                  | 56 (incluindo 14 do painel admin)                        |
| Tabelas                   | 15                  | 30 (migração `003_sprint3.sql`)                          |
| ADRs                      | 4                   | 11                                                       |

Medições não funcionais: [sprint3/DESEMPENHO.md](sprint3/DESEMPENHO.md) (4G simulada e economia de dados).

## Revisões feitas

- **Segurança** (2FA, sessões, admin, CSV, fotos, cartões, auditoria, IDOR): nenhum achado crítico ou alto; os médios e
  baixos estão em [sprint3/VERIFICACAO.md](sprint3/VERIFICACAO.md).
- **App** (hooks, efeitos, painel, offline, acessibilidade): 1 bug corrigido (economia de dados alterada durante o render).
- **Testes** acharam e corrigiram: admin sem 2FA não conseguia ativá-lo, filtro da auditoria com `_`, resumo diário
  vazio, abas sem `aria-selected` no navegador, contraste do texto fraco abaixo de AA, botão "ouvir" faltando no ao vivo.
- **Verificação independente** item a item, por um revisor que não participou da implementação: 48 itens, 20 completados (testes,
  documentação e 2 trechos de especificação).

## Ressalvas

1. Câmera, microfone, sensor de luz e GPS em movimento foram validados por lógica testada e no emulador; o teste no
   celular físico segue o roteiro [sprint3/CHECKLIST-CELULAR.md](sprint3/CHECKLIST-CELULAR.md).
2. A recarga do cartão é simulada (sem pagamento real), como pede a especificação.
3. Push com o app fechado continua opcional (Firebase não usado).
4. Primeira abertura da versão web sem cache em 4G fica em ~2,0 s (no limite do RNF4); no APK esse caso não existe.
5. `npm audit` do app aponta 12 alertas em ferramentas do Expo (CLI e dependências de build); a correção exige o Expo
   SDK 58, uma troca de versão grande demais para o fim do projeto. API e E2E: 0 alertas.

## Como demonstrar

Painel em [ADMIN.md](ADMIN.md).
