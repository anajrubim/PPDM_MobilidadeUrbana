# Importação CSV (US34)

Painel → **Importar CSV** (ou `POST /api/v1/admin/import/csv?dryRun=1|0`, multipart). Modelos prontos em
[`docs/csv-modelos/`](csv-modelos/) e no botão **Modelo** de cada arquivo no painel.

## Regras gerais

| Regra                          | Valor                                                                                                                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arquivos (campos do multipart) | `paradas`, `linhas`, `linha_paradas` — envie um, dois ou os três                                                                                         |
| Tamanho                        | até **2 MB** por arquivo                                                                                                                                 |
| Linhas                         | até **5.000** por arquivo (sem contar o cabeçalho)                                                                                                       |
| Codificação                    | UTF-8 com ou sem BOM; se não for UTF-8 válido, lido como Latin-1 (Excel antigo)                                                                          |
| Separador                      | `;` ou `,` — detectado pelo cabeçalho                                                                                                                    |
| Cabeçalho                      | obrigatório; nomes sem diferenciar acento nem maiúsculas (`Código` = `codigo`)                                                                           |
| Pré-visualização (`dryRun=1`)  | resumo por tipo (criar / atualizar / inalterado) + lista de erros `{arquivo, linha, campo, mensagem}`; nada é gravado                                    |
| Confirmação (`dryRun=0`)       | **uma transação**: qualquer erro → nada gravado (resposta 422 com os erros)                                                                              |
| Chave natural                  | parada = `codigo`; linha = `numero`. Existe → atualiza; não existe → cria                                                                                |
| Depois de gravar               | a rede é recarregada (o app recebe a nova `X-Network-Version`), a importação vai para a auditoria e quem usa a região de uma linha nova é avisado (RF75) |

## `paradas.csv`

| Coluna       | Obrigatória | Formato                                                  |
| ------------ | ----------- | -------------------------------------------------------- |
| `codigo`     | sim         | até 12 letras, números ou hífen (único)                  |
| `nome`       | sim         | 2 a 80 caracteres                                        |
| `lat`, `lng` | sim         | número decimal com ponto ou vírgula (−90..90, −180..180) |
| `zona`       | não         | código de uma zona tarifária existente (`A`, `B`, `C`)   |

## `linhas.csv`

| Coluna                           | Obrigatória | Formato                                                   |
| -------------------------------- | ----------- | --------------------------------------------------------- |
| `numero`                         | sim         | até 10 letras, números ou hífen (único)                   |
| `nome`, `origem`, `destino`      | sim         | 2 a 80 caracteres                                         |
| `tipo_servico`                   | sim         | `normal` (ou `comum`), `executivo`, `noturno`, `expresso` |
| `cor`                            | sim         | `#RRGGBB`                                                 |
| `primeira_saida`, `ultima_saida` | sim         | `HH:MM`, última depois da primeira                        |
| `intervalo_min`                  | sim         | inteiro de 2 a 240                                        |
| `status`                         | não         | `ativa` (padrão) ou `inativa`                             |

## `linha_paradas.csv` (trajetos)

| Coluna                 | Obrigatória | Formato                                                     |
| ---------------------- | ----------- | ----------------------------------------------------------- |
| `numero_linha`         | sim         | linha existente ou do mesmo envio                           |
| `codigo_parada`        | sim         | parada existente ou do mesmo envio                          |
| `ordem`                | sim         | inteiro a partir de 1, sem repetir na mesma linha           |
| `minutos_desde_inicio` | sim         | 0 na primeira parada; não pode diminuir ao longo do trajeto |

Quando uma linha aparece em `linha_paradas.csv`, o trajeto dela é **substituído** inteiro (mínimo de 2 paradas).
Linha nova precisa de trajeto no mesmo envio.

## Erros comuns

| Mensagem                                          | O que fazer                                   |
| ------------------------------------------------- | --------------------------------------------- |
| `Coluna obrigatória ausente: …`                   | confira o cabeçalho com o modelo              |
| `Código … repetido no arquivo`                    | cada parada/linha só uma vez por arquivo      |
| `Zona … não existe`                               | cadastre a zona em **Tarifas** ou deixe vazio |
| `Os minutos precisam crescer ao longo do trajeto` | ajuste `minutos_desde_inicio`                 |
| `Máximo de 5000 linhas por arquivo`               | divida o arquivo                              |

## Exportação de relatórios (US36)

`GET /admin/reports/usage|ratings?from&to&format=csv|json`. CSV com `;` e BOM UTF-8 (abre direto no Excel). Toda célula
que começa com `=`, `+`, `-`, `@`, TAB ou CR recebe `'` na frente (proteção contra injeção de fórmula). Nome do arquivo:
`relatorio-uso-AAAA-MM-DD.csv` / `relatorio-avaliacoes-AAAA-MM-DD.csv`.
