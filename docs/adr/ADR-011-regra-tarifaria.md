# ADR-011 — Regra tarifária de demonstração

**Status:** aceito (Sprint 3, US41, RF77)

## Decisão

- Zonas tarifárias com valor fixo, editáveis no painel (seed: A R$ 5,00 · B R$ 5,90 · C R$ 7,10). Toda parada tem
  `zone_id`.
- **Tarifa da viagem = a da maior zona entre as paradas usadas.** Baldeação em até **2 horas** desde o primeiro
  embarque não cobra de novo; depois disso, nova tarifa.
- Sem localização, a “minha zona” das Preferências entra no cálculo do planejador.
- RF77 — economia estimada no mês em relação ao carro, rotulada como estimativa: custo do carro R$ 0,90/km +
  R$ 6,00 de estacionamento por viagem; tempo do carro a 25 km/h no pico + 10 min para estacionar; menos a tarifa e o
  tempo reais das viagens concluídas. Valores negativos contam como zero.

## Consequências

- É uma regra simples e explícita para demonstração; a integração com a bilhetagem real (integração temporal por
  cartão, meia-passagem) fica no backlog estendido.
