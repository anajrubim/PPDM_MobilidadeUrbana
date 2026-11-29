# ADR-005 — Painel administrativo dentro do app Expo e autorização

**Status:** aceito (Sprint 3, US32–US38, RQ-ADM-MOBILE)

## Contexto

O backlog pede um painel próprio para a operação e o requisito RQ-ADM-MOBILE exige que ele funcione no celular
(360×640) e no PC (1920×1080). Um segundo projeto web (Next.js, React Admin) duplicaria tema, cliente HTTP, mapa e
tipos, e precisaria de outro deploy.

## Decisão

- O painel é um grupo de rotas do próprio app (`mobile/src/app/admin/*`), servido pelo mesmo bundle web e pelo APK.
- `admin/_layout.tsx` é a guarda: sem sessão → `/admin/login`; conta sem `role = 'admin'` → “Acesso restrito”.
  A guarda do app não é a segurança: **toda** rota `/api/v1/admin/*` passa por `requireAuth` + `requireAdmin`
  (401 sem token, 403 para usuário comum) e tem limite de requisições próprio.
- Navegação por largura (`useWindowDimensions`): ≥ 1024 px barra lateral, 600–1023 px gaveta, < 600 px barra inferior
  - tela “Mais” (`components/admin/AdminShell.tsx`). Tabelas viram cartões (`DataList`).
- Admin sempre com 2FA (ADR-006): o login devolve `mfaSetupRequired` até o admin ativar.
- Toda escrita do admin grava na auditoria (`adminAudit`).

## Consequências

- Um só código e um só deploy; o painel ganha tema escuro, offline-banner e acessibilidade do app.
- O bundle do app inclui as telas do admin (carregadas sob demanda pelo Expo Router; ~5 % do tamanho).
- O papel `admin` é atribuído só pelo banco/seed (não há tela para promover usuários — fora do escopo).
