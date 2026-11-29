# Desempenho — RNF4 (tempo de exibição) e RNF7 (consumo de dados)

Medido em 28/11/2026 no app web (build `mobile/dist`, servido por `e2e/serve-web.mjs`) contra a API de desenvolvimento
(banco `dmr`), com o script `e2e/video/rnf-desempenho.mjs` (Playwright 1.56, Chromium, tela 390x844, conta `marina@email.com`).

## Método

- **Rede emulada** pelo DevTools Protocol (`Network.emulateNetworkConditions`): 9 Mbps de download, 1,5 Mbps de upload e
  170 ms de latência (4G comum).
- **RNF4 (meta < 2 s)**: 5 execuções de cada cenário. O tempo vai do início da navegação até a tela estar pronta:
  - lista de linhas: o título "Todas as linhas (N)" e o primeiro cartão de linha visíveis;
  - mapa da linha (detalhe da linha 175): o trajeto (polyline do Leaflet) desenhado no iframe do mapa; à parte, o tempo
    até o primeiro tile do fundo do mapa (vem da internet: OpenStreetMap).
  - Três cenários: (a) **primeira abertura** pela URL, com contexto novo e cache desligado (baixa o app inteiro);
    (b) **reabertura** pela URL com o cache HTTP já preenchido; (c) **navegação dentro do app** (toque na aba Linhas e
    depois na linha 175), que é o uso normal.
  - Mediana e p95 (posto mais próximo; com 5 amostras o p95 é o maior valor).
- **RNF7**: soma de `encodedDataLength` dos eventos `Network.loadingFinished` (bytes que passaram pela rede, com
  cabeçalhos) durante a navegação padrão: início (10 s) → aba Linhas (5 s) → linha 175 com mapa (10 s) → ônibus ao vivo
  da linha 175 por 60 s → detalhe da parada Terminal Central (10 s), cerca de 100 s com as esperas de carregamento.
  Rodada duas vezes, cada uma num contexto novo (sem cache), com a economia de dados **desligada** e **ligada**
  (`PATCH /api/v1/me/preferences {"dataSaver": true|false}`; a tela ao vivo confirma "atualizada a cada 15 s (economia de dados)").
  O HTML do mapa (iframe `srcdoc`, Leaflet embutido, ~173 KB por mapa) é gerado no próprio app e não passa pela rede:
  fica fora do total.

## RNF4 — tempo até a tela pronta (ms, 5 execuções)

| Cenário                             | Tela                    | Execuções                        | Mediana | p95  | Meta < 2 s         |
| ----------------------------------- | ----------------------- | -------------------------------- | ------- | ---- | ------------------ |
| Navegação no app                    | Lista de linhas         | 336 / 290 / 299 / 310 / 318      | 310     | 336  | **passa**          |
| Navegação no app                    | Mapa da linha (trajeto) | 426 / 312 / 286 / 309 / 434      | 312     | 434  | **passa**          |
| Navegação no app                    | Mapa + 1º tile          | 673 / 1179 / 656 / 659 / 666     | 666     | 1179 | **passa**          |
| Reabertura (cache HTTP)             | Lista de linhas         | 1117 / 1110 / 1102 / 1082 / 1136 | 1110    | 1136 | **passa**          |
| Reabertura (cache HTTP)             | Mapa da linha (trajeto) | 1052 / 1071 / 1038 / 1021 / 1036 | 1038    | 1071 | **passa**          |
| Reabertura (cache HTTP)             | Mapa + 1º tile          | 1062 / 1087 / 1046 / 1130 / 1048 | 1062    | 1130 | **passa**          |
| Primeira abertura (sem cache, gzip) | Lista de linhas         | 2023 / 2012 / 2006 / 2002 / 2002 | 2006    | 2023 | no limite (+0,3 %) |
| Primeira abertura (sem cache, gzip) | Mapa da linha (trajeto) | 2024 / 2021 / 2001 / 2004 / 2022 | 2021    | 2024 | no limite (+1 %)   |
| Primeira abertura (sem cache, gzip) | Mapa + 1º tile          | 2252 / 2132 / 2104 / 2108 / 2070 | 2108    | 2252 | não passa          |

**Resultado:** dentro do app (uso normal) e na reabertura, lista e mapa ficam bem abaixo de 2 s. Na **primeira abertura
da versão web sem nenhum cache**, o navegador baixa o app inteiro (pacote JavaScript de 1,9 MB, ~0,55 MB com gzip):
sem compressão eram ~3,5 s; depois que o `e2e/serve-web.mjs` passou a comprimir (como um servidor de produção), a tela
fica pronta em ~2,0 s, no limite da meta. No APK Android o pacote já vem instalado, então esse cenário não existe no
celular; o equivalente lá é a "reabertura" (~1,1 s com a latência de 4G).

## RNF7 — bytes transferidos na navegação padrão

| Economia de dados | Requisições | Total                 | App (JS/fontes, localhost:8081) | API        | Tiles do mapa |
| ----------------- | ----------- | --------------------- | ------------------------------- | ---------- | ------------- |
| Desligada         | 137         | 2.952.527 B (2,95 MB) | 2.435.296 B                     | 91.643 B   | 425.588 B     |
| Ligada            | 109         | 2.880.604 B (2,88 MB) | 2.435.296 B                     | 58.986 B   | 386.322 B     |
| **Economia**      | −28         | **2,4 %**             | 0 %                             | **35,6 %** | **9,2 %**     |

Sem o pacote do app (que é igual nos dois casos e, no APK, não é baixado), os dados de uso caem de 517.231 B para
445.308 B: **13,9 % a menos**. A maior parte vem da tela ao vivo (atualização a cada 15 s em vez de 5 s) e do zoom máximo
menor dos tiles; as fotos da parada só carregam ao tocar.

## Como refazer

```bash
# API (porta 3333) e build web servido na 8081 — ver e2e/playwright.config.ts
cd backend && npx tsx src/server.ts
cd mobile && npx expo export -p web && cd ../e2e && node serve-web.mjs
# Medições (≈ 2 min para o RNF4 e ≈ 4 min para o RNF7)
cd e2e && node video/rnf-desempenho.mjs          # ou: ... rnf4 | ... rnf7
RUNS=10 LIVE_SECONDS=90 node video/rnf-desempenho.mjs   # mais amostras / mais tempo na tela ao vivo
```

Os números brutos ficam em `e2e/video/out/desempenho.json`. Os tiles vêm da internet (pelo proxy `HTTPS_PROXY`, se houver),
então o tempo do "1º tile" varia com a conexão real da máquina.
