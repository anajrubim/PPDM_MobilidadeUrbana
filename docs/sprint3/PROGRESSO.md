# Progresso — Sprint 3

## Decisões do início (0-00)

- Teste do APK: emulador; celular no último passo (H-13), com o checklist documentado.
- Firebase: não. Google Maps: não. Apagar os arquivos temporários no fim: sim.
- Conta admin de demonstração: `admin@mobilidade.gov.br` / `Admin@123`.
- Testes e revisões concentrados na etapa H.
- Ambiente: PostgreSQL 16 na porta 5434 (`dmr`/`dmr`), branch `sprint3`.

## Tarefas

| Etapa                                                                                                                                | Status                     |
| ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| 0 — preparação, ADRs 005–011, contrato da API                                                                                        | feito                      |
| A — migração 003, preferências sincronizadas, sessões, NetworkCache/NOTIFY, tema, unidades, auditoria, 2FA (API e app)               | feito                      |
| B — painel admin no app, linhas/paradas (soft delete), editor de trajeto, CSV com simulação, RF75                                    | feito                      |
| C — manutenções, comunicados, relatórios + exportação, gráficos RF37, moderação, QR, auditoria no painel                             | feito                      |
| D — zona tarifária/custo + RF77, tipos combináveis, economia de dados, provedor de mapa, estilo de favorito, resumo diário, tutorial | feito                      |
| E — QR (leitura), fotos do ponto, cartão + código de barras, voz, brilho, TTS                                                        | feito                      |
| F — viagem ativa (embarque GPS, aviso de descida, recálculo, RF81), rotas personalizadas                                             | feito                      |
| G — pontos, sugestões, POIs, contato de emergência, lugares, RF27/RF68                                                               | feito                      |
| Docs — API, ADMIN, CSV, BACKUP, NOTIFICACOES, ARQUITETURA, GUIA, ROTEIRO, README                                                     | feito                      |
| H — testes, revisões, clone limpo, RNFs, prints/vídeo, verificador independente, tag                                                 | feito (ver VERIFICACAO.md) |
| H — APK no Windows, cópia final e limpeza no PC, teste no celular                                                                    | aguardando o PC ligar      |

Typecheck e lint limpos ao fim de cada etapa; `npx expo export -p web` passou.
