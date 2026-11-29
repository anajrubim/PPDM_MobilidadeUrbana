# ADR-008 — Escrita na rede de transporte pelo admin

**Status:** aceito (Sprint 3, US33, US34, US38)

## Contexto

Até a Sprint 2 a rede (linhas, paradas, horários) era só leitura, carregada uma vez num cache em memória
(`NetworkCache`). Com o painel, ela passa a mudar em produção.

## Decisão

- **Recarga:** toda escrita (CRUD, importação CSV) chama `cache.reload()`, que incrementa `version`. A versão vai em
  `/health` e no cabeçalho `X-Network-Version`; o app compara e, se mudou, invalida linhas/paradas/planos e marca o
  download offline como desatualizado (A-04).
- **Várias instâncias:** `reload({ notify: true })` faz `NOTIFY network_changed`; cada instância da API mantém um
  `LISTEN` (com reconexão) e recarrega.
- **Arquivar x excluir:** linha sem nenhuma referência (favoritas, viagens, avaliações, denúncias, alertas) é apagada;
  com referências é **arquivada** (`archived_at`): some das listas, do planejador e da busca, o histórico mantém o nome,
  favoritas mostram “Linha desativada” e os alertas de proximidade são desligados com aviso ao dono.
- **Manutenção** é um `service_alert` com `kind = 'maintenance'` (mesma tabela dos avisos): reaproveita as
  notificações do monitor; planejador, “ao vivo” e previsões escondem a linha no período (`maskLines`).
- **Importação** é tudo-ou-nada numa transação, com pré-visualização obrigatória no painel.
- Paradas usadas por alguma linha não podem ser excluídas (409).

## Consequências

- Recarga custa uma leitura completa da rede (centenas de linhas: milissegundos) — aceitável para a frequência de
  escrita do admin.
- Arquivadas não voltam pela interface (reativar = criar de novo); registrado como evolução.
