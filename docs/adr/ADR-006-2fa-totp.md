# ADR-006 — 2FA com TOTP e segredo cifrado

**Status:** aceito (Sprint 3, US55)

## Decisão

- TOTP (RFC 6238, SHA-1, 6 dígitos, passo de 30 s, tolerância de ±1 passo) implementado em `backend/src/lib/totp.ts`
  com `node:crypto` — sem dependência nova. Funciona com qualquer app autenticador.
- O segredo é cifrado com **AES-256-GCM** (`lib/secret-box.ts`) usando `MFA_ENC_KEY` (32 bytes em base64,
  obrigatória em produção). O banco nunca guarda o segredo em claro.
- Anti-reuso: `users.mfa_last_step` guarda o último passo aceito; o mesmo código não entra duas vezes.
- Força bruta: 5 tentativas erradas em 5 minutos por usuário e por IP bloqueiam novas tentativas (contadas pela
  auditoria `auth.mfa_failed`).
- 10 códigos de recuperação de uso único, guardados como hash SHA-256; regeneráveis em Segurança.
- Login com 2FA em dois passos: `/auth/login` devolve `mfaToken` (JWT de 5 min com `purpose`), aceito só em
  `/auth/mfa/verify`. Ativar o 2FA, trocar a senha ou redefinir a senha revoga as outras sessões.
- Administradores são obrigados a ativar (`mfaSetupRequired`).
- A auditoria nunca grava código, segredo ou código de recuperação (filtro de campos sensíveis em `lib/audit.ts`).

## Consequências

- Perder a `MFA_ENC_KEY` invalida todos os 2FA (usuários usam um código de recuperação e reativam). A chave entra no
  procedimento de backup de segredos (docs/BACKUP.md).
- Conta de demonstração com segredo fixo (`npm --prefix backend run totp` mostra o código) — só no seed.
