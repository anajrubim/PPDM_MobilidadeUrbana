import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { hotp, stepOf } from '../src/lib/totp.js';
import { ADMIN_ROUTES, adminLogin, adminWithoutMfa, userLogin } from './admin-helpers.js';
import { auth, useTestApp } from './helpers.js';

const ctx = useTestApp({ withNetwork: true });
const api = () => request(ctx.app);
const call = (method: (typeof ADMIN_ROUTES)[number][0], path: string) => api()[method](`/api/v1/admin${path}`);

describe('B-01 — acesso ao painel: sem login → 401', () => {
  it.each(ADMIN_ROUTES)('%s %s sem token responde 401', async (method, path) => {
    const res = await call(method, path).expect(401);
    expect(res.body.error.code).toBe('unauthorized');
  });
});

describe('B-01 — acesso ao painel: usuário comum → 403', () => {
  it.each(ADMIN_ROUTES)('%s %s com usuário comum responde 403', async (method, path) => {
    const { token } = await userLogin(ctx);
    const res = await call(method, path).set(auth(token)).expect(403);
    expect(res.body.error.code).toBe('forbidden');
  });
});

describe('B-01 — admin sem 2FA ativo → 403 mfa_required', () => {
  it.each(ADMIN_ROUTES)('%s %s com admin sem 2FA responde 403 mfa_required', async (method, path) => {
    const { token } = await adminWithoutMfa(ctx);
    const res = await call(method, path).set(auth(token)).expect(403);
    expect(res.body.error.code).toBe('mfa_required');
  });
});

describe('B-01 — fluxo de login do administrador', () => {
  it('admin sem 2FA recebe só o token de configuração, que não abre o painel', async () => {
    await adminWithoutMfa(ctx, 'novo@email.com');
    const login = await api().post('/api/v1/auth/login').send({ email: 'novo@email.com', password: 'Senha@123' }).expect(200);
    expect(login.body.data).toMatchObject({ mfaSetupRequired: true, mfaToken: expect.any(String) });
    expect(login.body.data.token).toBeUndefined();
    await api().get('/api/v1/admin/overview').set(auth(login.body.data.mfaToken)).expect(401);
  });

  it('configura e ativa o 2FA com o código TOTP e recebe a sessão completa do painel', async () => {
    const admin = await adminLogin(ctx);
    expect(admin.recoveryCodes).toHaveLength(10);
    const res = await api().get('/api/v1/admin/overview').set(auth(admin.token)).expect(200);
    expect(res.body.data).toHaveProperty('activeLines');
    const status = await api().get('/api/v1/me/mfa/status').set(auth(admin.token)).expect(200);
    expect(status.body.data).toMatchObject({ enabled: true, required: true });
  });

  it('com 2FA ativo, o login pede o código e /auth/mfa/verify devolve um token aceito pelo painel', async () => {
    const admin = await adminLogin(ctx);
    ctx.now.value = new Date(ctx.now.value.getTime() + 60_000);
    const login = await api().post('/api/v1/auth/login').send({ email: admin.email, password: 'Senha@123' }).expect(200);
    expect(login.body.data.mfaRequired).toBe(true);
    await api().get('/api/v1/admin/overview').set(auth(login.body.data.mfaToken)).expect(401);
    // Código errado não passa
    await api().post('/api/v1/auth/mfa/verify').send({ mfaToken: login.body.data.mfaToken, code: '000000' }).expect(400);
    const ok = await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: login.body.data.mfaToken, code: hotp(admin.secret, stepOf(ctx.now.value)) })
      .expect(200);
    await api().get('/api/v1/admin/overview').set(auth(ok.body.data.token)).expect(200);
  });

  it('administrador não pode desativar o 2FA', async () => {
    const admin = await adminLogin(ctx);
    ctx.now.value = new Date(ctx.now.value.getTime() + 60_000);
    const res = await api()
      .post('/api/v1/me/mfa/disable')
      .set(auth(admin.token))
      .send({ password: 'Senha@123', code: hotp(admin.secret, stepOf(ctx.now.value)) })
      .expect(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('rebaixar o admin para usuário corta o acesso na hora (papel lido do banco)', async () => {
    const admin = await adminLogin(ctx);
    await api().get('/api/v1/admin/lines').set(auth(admin.token)).expect(200);
    await ctx.deps.db.query("UPDATE users SET role = 'user' WHERE id = $1", [admin.id]);
    await api().get('/api/v1/admin/lines').set(auth(admin.token)).expect(403);
  });

  it('token inválido ou de sessão revogada responde 401', async () => {
    const admin = await adminLogin(ctx);
    await api().get('/api/v1/admin/lines').set(auth('abc.def.ghi')).expect(401);
    await ctx.deps.db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1', [admin.id]);
    await api().get('/api/v1/admin/lines').set(auth(admin.token)).expect(401);
  });
});
