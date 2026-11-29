# Verificação final — Sprint 3 (v1.0.0)

Data: 28/11/2026. Ambiente de integração: Linux, Node 22, PostgreSQL 16 (porta 5434). Commit verificado: tag
`v1.0.0-sprint3`.

## Resultado

| Verificação                 | Comando                                                                           | Resultado                                                                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Lint (API e app)            | `npm run lint`                                                                    | ✅ sem avisos                                                                                                                              |
| Tipos (API e app)           | `npm run typecheck`                                                               | ✅                                                                                                                                         |
| Testes da API               | `npm run test:backend -- --coverage`                                              | ✅ 538/538 · linhas 92,8 % · statements 92,0 % · funções 91,9 % · branches 87,9 % (limites do CI: 90/90/90/85)                             |
| Rotas do painel             | `backend/test/admin-auth.test.ts`                                                 | ✅ 34 rotas `/admin` × (401 sem token, 403 usuário comum, 403 admin sem 2FA)                                                               |
| Testes do app               | `npm run test:mobile`                                                             | ✅ 229/229                                                                                                                                 |
| Ponta a ponta               | `npm run test:e2e`                                                                | ✅ 243/243 (81 cenários × desktop, Pixel 7 e iPhone 13/WebKit), 9,6 min, nenhum instável                                                   |
| Clone limpo                 | `git clone` do bundle → `npm ci` → lint, tipos, testes, build da API e export web | ✅ (o `npm ci` do app falhou na primeira tentativa depois de um `npm audit fix`; o lockfile foi revertido e a verificação refeita do zero) |
| Build                       | `npm run build` (API) e `npx expo export -p web` (app)                            | ✅                                                                                                                                         |
| Projeto Android             | `npx expo prebuild --platform android`                                            | ✅ versão 1.0.0 (versionCode 3), permissões de câmera e microfone                                                                          |
| Backup e restauração (RNF6) | `npm run backup` → apagar tabela e auditoria → `npm run restore`                  | ✅ contagens iguais (usuários, fotos, auditoria, linhas) e `backend/uploads` restaurado                                                    |
| Desempenho (RNF4/RNF7)      | `node e2e/video/rnf-desempenho.mjs`                                               | ✅ no uso normal ([DESEMPENHO.md](DESEMPENHO.md)); primeira abertura web sem cache no limite (~2,0 s)                                      |
| `npm audit --omit=dev`      | backend, mobile, e2e                                                              | API 0 · E2E 0 · app 12 (6 altos) só em ferramentas do Expo SDK 57; correção exige SDK 58                                                   |
| CI                          | `.github/workflows/ci.yml`                                                        | ✅ YAML válido; E2E com Chromium + WebKit nos 3 projetos                                                                                   |

## Produção (deploy-checklist)

- API em contêiner com `NODE_ENV=production`, usuário sem privilégio (`USER node`), `HEALTHCHECK` e
  `restart: unless-stopped` no compose; banco com healthcheck; backup diário com fotos e retenção.
- Em produção a API recusa subir sem `JWT_SECRET`, `MFA_ENC_KEY`, `CARD_HASH_KEY` e `PUBLIC_SHARE_URL` (testado);
  HTTPS obrigatório por padrão, HSTS, CORS configurável, limites de tentativas por IP e por usuário.
- Guardar `MFA_ENC_KEY` e `CARD_HASH_KEY` fora do servidor ([BACKUP.md](../BACKUP.md)).

## Revisões (achados médios e baixos, sem correção obrigatória)

Segurança (nenhum crítico ou alto):

1. `/me/mfa/disable` e `/me/mfa/recovery-codes` conferem a senha antes do bloqueio do 2FA (exige sessão roubada).
2. Quem sabe a senha pode bloquear o login por 2FA da vítima por 5 minutos errando códigos.
3. O QR do ponto usa o host da requisição se `PUBLIC_SHARE_URL` não estiver definido (só admin chega lá; em produção
   a variável é obrigatória).
4. Se o banco desfizer a transação do upload, o arquivo da foto fica órfão na pasta.
5. Tokens de acesso valem 30 dias (revogáveis por aparelho).
6. A auditoria oculta qualquer campo chamado `code`, inclusive o código da linha (cosmético).
   Corrigidos nesta etapa: curingas `%`/`_` nos filtros da auditoria.

App: corrigidos a economia de dados alterada durante o render e as preferências sem valores padrão. Ficam
registrados: depois de um recálculo, o resultado do embarque vai para a viagem original; a fila offline descarta
itens em erro 5xx; vários toques rápidos no favorito convergem só depois da resposta do servidor.

## Pendências que dependem do PC

O PC estava desligado no fim da etapa H, então ficaram para quando ele voltar:

- **H-01/H-07:** compilar o APK no Windows (`ANDROID-WINDOWS.bat`) e rodar o roteiro no emulador.
- **H-12:** copiar a versão final para `DMR\Sprint03` e apagar `_s1.tgz`, `_sprint02.tgz`, `Sprint02.rar`,
  `_sprint03.tgz` e `_tmp_sprint03`.
- **H-13:** teste no celular com o [CHECKLIST-CELULAR.md](CHECKLIST-CELULAR.md).

O pacote completo (`sprint03.bundle` com o histórico e a tag, `_sprint03.tgz` com os arquivos e o vídeo) ficou nos
arquivos do projeto para a cópia.
