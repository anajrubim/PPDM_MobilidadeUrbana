# Relatório final — Mobilidade Urbana 1.0.0

App de transporte público para passageiros e para a gestão municipal, construído em três sprints sobre a rede de
demonstração de São José dos Campos. Este relatório resume o que foi entregue, os números, as decisões e como evoluir.

## 1. O que cada sprint entregou

| Sprint | Versão    | Foco                                                                                                                                                                         | Histórias                                                    |
| ------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 1      | 0.1.0     | Base: contas, linhas, paradas, mapa, favoritos, dashboard, API segura, Git e pipeline                                                                                        | US01–US14 ([SPRINT-01](SPRINT-01.md))                        |
| 2      | 0.2.0     | Companheiro de viagem: planejamento com baldeação, tempo real, notificações, histórico, avaliações, denúncias, compartilhamento, offline, backups, Android                   | US15–US31, 65 pontos ([SPRINT-02](SPRINT-02.md))             |
| 3      | **1.0.0** | Produto completo: painel admin com 2FA (também no celular), personalização sincronizada, tarifas, QR, voz, fotos, cartão, viagem ativa por GPS, rotas personalizadas, pontos | US32–US57, RQ-ADM-MOBILE, 16 RFs ([SPRINT-03](SPRINT-03.md)) |

## 2. Números da versão 1.0.0

|                                                | Valor                                                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| User stories entregues                         | 57 (US01–US57) + requisito do PO + 16 RFs extras                                                        |
| Testes da API (Vitest + Supertest, banco real) | 538 · 92,8 % das linhas cobertas                                                                        |
| Testes do app (Jest)                           | 229                                                                                                     |
| Testes ponta a ponta (Playwright)              | 81 cenários × 3 aparelhos (computador, Pixel 7, iPhone 13 com WebKit)                                   |
| Telas                                          | 56 (42 do passageiro, 14 do painel)                                                                     |
| Tabelas no banco                               | 30 (3 migrações)                                                                                        |
| Decisões registradas                           | 11 ADRs                                                                                                 |
| Desempenho (4G simulada)                       | lista de linhas e mapa: ~0,3 s navegando no app, ~1,1 s reabrindo ([DESEMPENHO](sprint3/DESEMPENHO.md)) |
| Vulnerabilidades (`npm audit`, produção)       | API 0 · E2E 0 · app: 12 em ferramentas do Expo (ver ressalvas)                                          |

## 3. Arquitetura em uma página

- **API** Node 22 + TypeScript + Express 5 + PostgreSQL 16, organizada por domínio (`backend/src/modules/*`); validação
  com Zod, erros padronizados, HTTPS, limites de tentativas, auditoria. Cache da rede em memória com recarga por
  `LISTEN/NOTIFY` e versão da rede em todas as respostas.
- **App** Expo SDK 57 / React Native 0.86 / Expo Router: o mesmo código roda como APK Android, no Expo Go e no navegador.
  Dados com TanStack Query e cache persistente; mapa Leaflet + OpenStreetMap sem chave; fila offline para escritas.
- **Painel administrativo** dentro do próprio app, só para o perfil admin com 2FA; abas no celular e barra lateral no
  computador.
- **Entrega** Docker Compose (API, banco, backup a cada 24 h com fotos), GitHub Actions (lint, tipos, testes com limite
  de cobertura, E2E em 3 projetos, imagem no GHCR e deploy por SSH quando houver servidor).

Detalhes: [ARQUITETURA](ARQUITETURA.md) · [GUIA-DO-PROJETO](GUIA-DO-PROJETO.md) · [API](API.md).

## 4. Decisões (ADRs)

| ADR                                             | Decisão                                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| [001](adr/ADR-001-android-minimo.md)            | Android mínimo 7.0 (limite do React Native atual), com ressalva sobre o 5.0 pedido |
| [002](adr/ADR-002-tempo-real-simulado.md)       | Tempo real simulado e determinístico a partir da programação, com a API definitiva |
| [003](adr/ADR-003-notificacoes-sem-firebase.md) | Notificações sem depender do Firebase; push remoto plugável                        |
| [004](adr/ADR-004-offline.md)                   | Offline com cache persistente e horários calculados no aparelho                    |
| [005](adr/ADR-005-painel-admin-no-app.md)       | Painel admin como telas do próprio app, responsivo                                 |
| [006](adr/ADR-006-2fa-totp.md)                  | 2FA TOTP com segredo cifrado e códigos de recuperação; obrigatório para admin      |
| [007](adr/ADR-007-recursos-nativos.md)          | Câmera, voz, fala e brilho com módulos do Expo, degradando no navegador            |
| [008](adr/ADR-008-escrita-na-rede.md)           | Escrita na rede em transação, soft delete e auditoria                              |
| [009](adr/ADR-009-sincronizacao.md)             | Sincronização de preferências (último a gravar vence por campo) e versão da rede   |
| [010](adr/ADR-010-viagem-ativa.md)              | Viagem ativa como máquina de estados pura alimentada pelo GPS                      |
| [011](adr/ADR-011-regra-tarifaria.md)           | Regra tarifária por zona com integração na baldeação                               |

## 5. Segurança e privacidade

Senhas com bcrypt; sessões por aparelho revogáveis; 2FA com proteção contra repetição e bloqueio após erros; HTTPS e
HSTS; todas as rotas do painel exigem admin com 2FA (testadas uma a uma); cartão guardado só como HMAC + 4 dígitos;
fotos reprocessadas sem EXIF e com acesso controlado; CSV exportado protegido contra fórmulas; auditoria sem senhas,
tokens, códigos ou números de cartão; localização compartilhada com prazo e apagada ao encerrar.

## 6. Ressalvas

1. Tempo real simulado (ADR-002): trocar por um feed GTFS-Realtime é uma implementação nova do mesmo contrato.
2. Recarga do cartão simulada; push com o app fechado opcional (Firebase não configurado).
3. Android mínimo 7.0 (ADR-001).
4. Alertas do `npm audit` no app ficam nas ferramentas do Expo SDK 57; somem com a atualização para o SDK 58.
5. Recursos de câmera, microfone e sensor de luz validados por lógica testada e no emulador; roteiro do aparelho
   físico em [CHECKLIST-CELULAR](sprint3/CHECKLIST-CELULAR.md).

## 7. Backlog estendido (próximos passos sugeridos)

- Feed real de posição dos ônibus (GTFS-Realtime/AVL) no lugar da simulação.
- Pagamento real da recarga com um meio de pagamento homologado.
- Push com o app fechado (Firebase) e versão iOS (o app já roda em WebKit nos testes).
- Atualizar para o Expo SDK 58 e zerar os alertas do `npm audit` do app.
- Importação GTFS estático além do CSV; painel com permissões por papel (operador, gestor).
- Publicação na Play Store (assinatura, ficha da loja, política de privacidade).

## 8. Como rodar e apresentar

[README](../README.md) (instalação e comandos) ·
[ADMIN](ADMIN.md).
