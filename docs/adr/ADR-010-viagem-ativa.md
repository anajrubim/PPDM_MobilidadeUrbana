# ADR-010 — Viagem ativa em primeiro plano e limiares

**Status:** aceito (Sprint 3, US50, US51, US53, RF81)

## Decisão

- A viagem ativa roda **só com o app aberto** (GPS em primeiro plano, `watchPositionAsync` a cada 5 s/10 m; 15 s com
  economia de dados). Rastreamento em segundo plano exigiria permissão “o tempo todo”, serviço em primeiro plano e
  revisão da Play Store — fora do escopo.
- A lógica é uma função pura (`mobile/src/lib/active-trip.ts`, `step(plano, estado, leitura, contexto)`), testada sem
  React. Estados: `walking_to_stop` → `waiting` → `on_board (validated | unconfirmed | wrong_bus)` → `transfer` →
  `arriving` → `arrived`, e `off_route`.
- Limiares (constantes exportadas):
  | Regra                  | Valor                                                            |
  | ---------------------- | ---------------------------------------------------------------- |
  | Fora do trajeto        | > 120 m da perna atual em ≥ 3 leituras seguidas e ≥ 30 s         |
  | Embarcou               | velocidade > 8 km/h                                              |
  | Ônibus certo           | < 60 m do trajeto da linha + veículo simulado da linha a < 150 m |
  | Ônibus errado          | perto (< 60 m) do trajeto de outra linha e > 120 m da esperada   |
  | Prepare-se para descer | ≤ 400 m do ponto ou a 1 parada; uma vez por perna                |
  | Chegou                 | ≤ 50 m                                                           |
  | Recálculo              | automático 10 s após sair do trajeto; no máximo 1 por minuto     |
- “Simular percurso (demonstração)” (sempre disponível, inclusive no APK de release) gera posições ao longo do trajeto — usado
  no E2E e no vídeo. Nada simulado vai para a API como posição real.
- Ao terminar, a pessoa responde “Deu certo / Perdi o ônibus / Peguei o errado” (`POST /me/trips/:id/outcome`), que
  alimenta o relatório de embarque e dá 1 ponto (máx. 3/dia).

## Consequências

- Com o app em segundo plano a viagem pausa; o aviso de descida depende da tela ligada ou do app aberto.
