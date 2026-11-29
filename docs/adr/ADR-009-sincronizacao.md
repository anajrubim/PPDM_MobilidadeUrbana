# ADR-009 — Sincronização, sessões por aparelho e preferências no servidor

**Status:** aceito (Sprint 3, US39–US44, US54, pendências A-03)

## Decisão

- **Sessões:** cada login cria uma linha em `sessions` (id no JWT, rótulo do aparelho via `X-Device-Label`, último
  acesso). Perfil → Segurança lista os aparelhos e permite encerrar um ou “todos os outros”. Trocar/redefinir a senha
  ou ativar o 2FA revoga as demais.
- **Preferências** (tema, unidade, zona, mapa, economia de dados, brilho, voz, horário do resumo) ficam em
  `user_preferences` com `field_updated` por campo: **a escrita mais recente vence campo a campo** (o app manda
  `updatedAt` de quando a pessoa mudou). Sem conta ou sem rede, valem a cópia local e uma fila de pendências.
- **Fila offline** (`lib/sync-queue.ts`): favoritar/desfavoritar e personalizar favorita sem internet ficam numa fila
  com chave de agrupamento (a última ação vence) e são reenviados quando a conexão volta. Erro 4xx descarta o item.
- Ao voltar ao primeiro plano ou reconectar, preferências e dados da conta são revalidados.

## Consequências

- Duas mudanças do mesmo campo em aparelhos diferentes: vence a de `updatedAt` maior (relógio do aparelho). Aceitável
  para preferências; não usado para dados financeiros.
