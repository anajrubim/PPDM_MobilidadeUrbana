import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken } from '../src/lib/auth.js';
import { hotp, stepOf } from '../src/lib/totp.js';
import { MFA_MAX_FAILURES } from '../src/modules/auth/mfa.js';
import { auth, registerAndLogin, useTestApp } from './helpers.js';

const ctx = useTestApp();
const api = () => request(ctx.app);
const EMAIL = 'marina@email.com';
const PASSWORD = 'Senha@123';

const codeAt = (secret: string, at: Date) => hotp(secret, stepOf(at));
/** Avança o relógio da aplicação (o TOTP usa `deps.clock`). */
const advance = (ms: number) => (ctx.now.value = new Date(ctx.now.value.getTime() + ms));

/** Cadastra, configura e ativa o 2FA. Devolve segredo, códigos de recuperação e o token da sessão. */
async function userWithMfa() {
  const { token, id } = await registerAndLogin(ctx);
  const setup = await api().post('/api/v1/me/mfa/setup').set(auth(token)).expect(200);
  const secret = setup.body.data.secret as string;
  const enable = await api()
    .post('/api/v1/me/mfa/enable')
    .set(auth(token))
    .send({ code: codeAt(secret, ctx.now.value) })
    .expect(200);
  // O passo usado na ativação não vale de novo: segue para o próximo intervalo
  advance(60_000);
  return { token, id, secret, recoveryCodes: enable.body.data.recoveryCodes as string[] };
}

async function loginForMfa(): Promise<string> {
  const res = await api().post('/api/v1/auth/login').send({ email: EMAIL, password: PASSWORD }).expect(200);
  expect(res.body.data).toEqual({ mfaRequired: true, mfaToken: expect.any(String) });
  return res.body.data.mfaToken;
}

async function auditActions(userId: string): Promise<{ action: string; details: Record<string, unknown> }[]> {
  const { rows } = await ctx.deps.db.query<{ action: string; details: Record<string, unknown> }>(
    'SELECT action, details FROM audit_log WHERE actor_id = $1 ORDER BY id',
    [userId],
  );
  return rows;
}

/** As auditorias do login são gravadas sem aguardar a resposta. */
async function waitFor<T>(fn: () => Promise<T>, ok: (v: T) => boolean): Promise<T> {
  for (let i = 0; i < 50; i++) {
    const v = await fn();
    if (ok(v)) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  return fn();
}

afterEach(() => {
  vi.useRealTimers();
});

describe('US55 — configuração do 2FA (/me/mfa)', () => {
  it('status inicial: desligado, sem códigos', async () => {
    const { token } = await registerAndLogin(ctx);
    const res = await api().get('/api/v1/me/mfa/status').set(auth(token)).expect(200);
    expect(res.body.data).toEqual({ enabled: false, required: false, recoveryCodesLeft: 0 });
  });

  it('setup devolve segredo, URL otpauth e QR; o segredo fica cifrado no banco', async () => {
    const { token, id } = await registerAndLogin(ctx);
    const res = await api().post('/api/v1/me/mfa/setup').set(auth(token)).expect(200);
    const { secret, otpauthUrl, qrDataUrl } = res.body.data;
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(otpauthUrl).toContain(`secret=${secret}`);
    expect(otpauthUrl).toContain('marina%40email.com');
    expect(qrDataUrl).toMatch(/^data:image\/png;base64,/);
    const { rows } = await ctx.deps.db.query('SELECT mfa_secret_enc, mfa_enabled_at FROM users WHERE id = $1', [id]);
    expect(rows[0].mfa_secret_enc).toBeTruthy();
    expect(rows[0].mfa_secret_enc).not.toContain(secret);
    expect(rows[0].mfa_enabled_at).toBeNull();
  });

  it('enable confere o código, gera 10 códigos de recuperação e guarda só o hash', async () => {
    const { token, id, recoveryCodes } = await userWithMfa();
    expect(recoveryCodes).toHaveLength(10);
    for (const c of recoveryCodes) expect(c).toMatch(/^[0-9a-f]{5}-[0-9a-f]{5}$/);
    expect(new Set(recoveryCodes).size).toBe(10);
    const { rows } = await ctx.deps.db.query<{ code_hash: string }>('SELECT code_hash FROM mfa_recovery_codes WHERE user_id = $1', [id]);
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => r.code_hash)).not.toContain(recoveryCodes[0]);
    const status = await api().get('/api/v1/me/mfa/status').set(auth(token)).expect(200);
    expect(status.body.data).toEqual({ enabled: true, required: false, recoveryCodesLeft: 10 });
    // a sessão de quem ativou continua valendo
    const me = await api().get('/api/v1/me').set(auth(token)).expect(200);
    expect(me.body.data.mfaEnabled).toBe(true);
  });

  it('enable recusa código errado, formato inválido e quem não fez o setup', async () => {
    const { token } = await registerAndLogin(ctx);
    const noSetup = await api().post('/api/v1/me/mfa/enable').set(auth(token)).send({ code: '123456' }).expect(400);
    expect(noSetup.body.error.message).toMatch(/setup/);
    const { body } = await api().post('/api/v1/me/mfa/setup').set(auth(token)).expect(200);
    const wrong = String((Number(codeAt(body.data.secret, ctx.now.value)) + 1) % 1_000_000).padStart(6, '0');
    const res = await api().post('/api/v1/me/mfa/enable').set(auth(token)).send({ code: wrong }).expect(400);
    expect(res.body.error.code).toBe('invalid_code');
    await api().post('/api/v1/me/mfa/enable').set(auth(token)).send({ code: '12ab56' }).expect(422);
    await api().post('/api/v1/me/mfa/enable').set(auth(token)).send({}).expect(422);
  });

  it('setup e enable com o 2FA já ativo → 409', async () => {
    const { token, secret } = await userWithMfa();
    const a = await api().post('/api/v1/me/mfa/setup').set(auth(token)).expect(409);
    expect(a.body.error.code).toBe('mfa_already_enabled');
    await api()
      .post('/api/v1/me/mfa/enable')
      .set(auth(token))
      .send({ code: codeAt(secret, ctx.now.value) })
      .expect(409);
  });

  it('exige login (sem token ou com token inválido)', async () => {
    await api().get('/api/v1/me/mfa/status').expect(401);
    await api().post('/api/v1/me/mfa/setup').set(auth('lixo')).expect(401);
    await api().post('/api/v1/me/mfa/setup').set({ Authorization: 'Basic abc' }).expect(401);
  });

  it('disable exige senha e código; depois o login volta a ser direto', async () => {
    const { token, id, secret } = await userWithMfa();
    const wrongPass = await api()
      .post('/api/v1/me/mfa/disable')
      .set(auth(token))
      .send({ password: 'errada', code: codeAt(secret, ctx.now.value) })
      .expect(400);
    expect(wrongPass.body.error.code).toBe('wrong_password');
    const wrongCode = await api().post('/api/v1/me/mfa/disable').set(auth(token)).send({ password: PASSWORD, code: '000000' }).expect(400);
    expect(wrongCode.body.error.code).toBe('invalid_code');
    await api()
      .post('/api/v1/me/mfa/disable')
      .set(auth(token))
      .send({ password: PASSWORD, code: codeAt(secret, ctx.now.value) })
      .expect(204);
    const { rows } = await ctx.deps.db.query('SELECT mfa_secret_enc, mfa_enabled_at FROM users WHERE id = $1', [id]);
    expect(rows[0]).toEqual({ mfa_secret_enc: null, mfa_enabled_at: null });
    const login = await api().post('/api/v1/auth/login').send({ email: EMAIL, password: PASSWORD }).expect(200);
    expect(login.body.data.token).toEqual(expect.any(String));
    const again = await api().post('/api/v1/me/mfa/disable').set(auth(token)).send({ password: PASSWORD, code: '000000' }).expect(409);
    expect(again.body.error.code).toBe('mfa_not_enabled');
    expect((await auditActions(id)).map((a) => a.action)).toContain('mfa.disabled');
  });

  it('novos códigos de recuperação invalidam os antigos', async () => {
    const { token, secret, recoveryCodes } = await userWithMfa();
    await api().post('/api/v1/me/mfa/recovery-codes').set(auth(token)).send({ password: 'errada', code: '000000' }).expect(400);
    await api().post('/api/v1/me/mfa/recovery-codes').set(auth(token)).send({ password: PASSWORD, code: '000000' }).expect(400);
    const res = await api()
      .post('/api/v1/me/mfa/recovery-codes')
      .set(auth(token))
      .send({ password: PASSWORD, code: codeAt(secret, ctx.now.value) })
      .expect(200);
    const fresh = res.body.data.recoveryCodes as string[];
    expect(fresh).toHaveLength(10);
    expect(fresh).not.toContain(recoveryCodes[0]);

    const old = await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), recoveryCode: recoveryCodes[0] })
      .expect(400);
    expect(old.body.error.details[0].field).toBe('recoveryCode');
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), recoveryCode: fresh[0] })
      .expect(200);
  });

  it('recovery-codes sem 2FA ativo → 409', async () => {
    const { token } = await registerAndLogin(ctx);
    await api().post('/api/v1/me/mfa/recovery-codes').set(auth(token)).send({ password: PASSWORD, code: '123456' }).expect(409);
  });
});

describe('US55 — login em duas etapas (/auth/mfa/verify)', () => {
  it('login com 2FA devolve mfaToken em vez da sessão; o código libera a sessão', async () => {
    const { secret, id } = await userWithMfa();
    const mfaToken = await loginForMfa();
    // o mfaToken não serve como token de acesso
    await api().get('/api/v1/me').set(auth(mfaToken)).expect(401);
    const res = await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken, code: codeAt(secret, ctx.now.value) })
      .expect(200);
    expect(res.body.data.user).toMatchObject({ id, mfaEnabled: true });
    await api().get('/api/v1/me').set(auth(res.body.data.token)).expect(200);
  });

  it('o mesmo código não serve duas vezes (replay)', async () => {
    const { secret } = await userWithMfa();
    const code = codeAt(secret, ctx.now.value);
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), code })
      .expect(200);
    const res = await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), code })
      .expect(400);
    expect(res.body.error.code).toBe('invalid_code');
  });

  it('aceita código do intervalo anterior (relógio do celular atrasado)', async () => {
    const { secret } = await userWithMfa();
    const prev = hotp(secret, stepOf(ctx.now.value) - 1);
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), code: prev })
      .expect(200);
  });

  it('código de recuperação vale uma única vez (aceita maiúsculas e espaços)', async () => {
    const { token, recoveryCodes } = await userWithMfa();
    const messy = ` ${recoveryCodes[3]!.toUpperCase().replace('-', ' - ')} `;
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), recoveryCode: messy.trim() })
      .expect(200);
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), recoveryCode: recoveryCodes[3] })
      .expect(400);
    const status = await api().get('/api/v1/me/mfa/status').set(auth(token)).expect(200);
    expect(status.body.data.recoveryCodesLeft).toBe(9);
  });

  it('código errado → 400; corpo sem código → 422', async () => {
    await userWithMfa();
    const mfaToken = await loginForMfa();
    const res = await api().post('/api/v1/auth/mfa/verify').send({ mfaToken, code: '000000' }).expect(400);
    expect(res.body.error).toMatchObject({ code: 'invalid_code', details: [{ field: 'code' }] });
    await api().post('/api/v1/auth/mfa/verify').send({ mfaToken }).expect(422);
    await api().post('/api/v1/auth/mfa/verify').send({ mfaToken, code: '12' }).expect(422);
  });

  it(`bloqueia por 5 minutos depois de ${MFA_MAX_FAILURES} erros (429), mesmo com o código certo`, async () => {
    const { secret, id } = await userWithMfa();
    const mfaToken = await loginForMfa();
    for (let i = 0; i < MFA_MAX_FAILURES; i++) {
      await api().post('/api/v1/auth/mfa/verify').send({ mfaToken, code: '000000' }).expect(400);
    }
    const res = await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken, code: codeAt(secret, ctx.now.value) })
      .expect(429);
    expect(res.body.error.code).toBe('rate_limited');
    // falhas antigas (fora da janela) deixam de contar
    await ctx.deps.db.query(
      "UPDATE audit_log SET created_at = now() - interval '6 minutes' WHERE actor_id = $1 AND action = 'mfa.failed'",
      [id],
    );
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken, code: codeAt(secret, ctx.now.value) })
      .expect(200);
  });

  it('o bloqueio também vale para ativar o 2FA', async () => {
    const { token, id } = await registerAndLogin(ctx);
    const { body } = await api().post('/api/v1/me/mfa/setup').set(auth(token)).expect(200);
    for (let i = 0; i < MFA_MAX_FAILURES; i++)
      await api().post('/api/v1/me/mfa/enable').set(auth(token)).send({ code: '000000' }).expect(400);
    await api()
      .post('/api/v1/me/mfa/enable')
      .set(auth(token))
      .send({ code: codeAt(body.data.secret, ctx.now.value) })
      .expect(429);
    expect((await auditActions(id)).filter((a) => a.action === 'mfa.failed')).toHaveLength(MFA_MAX_FAILURES);
  });

  it('mfaToken expirado (5 min) → 401', async () => {
    const { secret } = await userWithMfa();
    const mfaToken = await loginForMfa();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 6 * 60_000);
    advance(6 * 60_000);
    const res = await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken, code: codeAt(secret, ctx.now.value) })
      .expect(401);
    expect(res.body.error.message).toMatch(/expirou/);
  });

  it('mfaToken inválido, de outro propósito ou de antes da troca de senha → 401', async () => {
    const { id, secret, token } = await userWithMfa();
    const secretKey = ctx.deps.config.JWT_SECRET;
    const code = codeAt(secret, ctx.now.value);
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: 'x'.repeat(20), code })
      .expect(401);
    const setupPurpose = jwt.sign({ tv: 0, purpose: 'mfa_setup' }, secretKey, { subject: id, expiresIn: '5m' });
    await api().post('/api/v1/auth/mfa/verify').send({ mfaToken: setupPurpose, code }).expect(401);
    // token de acesso também não serve como mfaToken
    await api().post('/api/v1/auth/mfa/verify').send({ mfaToken: token, code }).expect(401);
    const mfaToken = await loginForMfa();
    await ctx.deps.db.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [id]);
    await api().post('/api/v1/auth/mfa/verify').send({ mfaToken, code }).expect(401);
  });

  it('auditoria do login com 2FA e das falhas, sem senhas nem códigos', async () => {
    const { secret, id, recoveryCodes } = await userWithMfa();
    await api().post('/api/v1/auth/login').send({ email: EMAIL, password: 'errada' }).expect(401);
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), code: '000000' })
      .expect(400);
    const code = codeAt(secret, ctx.now.value);
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), code })
      .expect(200);
    await api()
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: await loginForMfa(), recoveryCode: recoveryCodes[0] })
      .expect(200);
    const rows = await waitFor(
      () => auditActions(id),
      (r) => r.filter((a) => a.action === 'auth.login').length >= 2 && r.some((a) => a.action === 'auth.login_failed'),
    );
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['mfa.enabled', 'auth.login_failed', 'mfa.failed', 'auth.login', 'mfa.recovery_used']));
    expect(rows.find((r) => r.action === 'auth.login')!.details).toEqual({ mfa: true });
    const all = JSON.stringify(rows);
    for (const s of [PASSWORD, 'errada', secret, code, recoveryCodes[0]!]) expect(all).not.toContain(s);
  });

  it('o login registra o evento de uso "login"', async () => {
    const { id } = await registerAndLogin(ctx);
    await api().post('/api/v1/auth/login').send({ email: EMAIL, password: PASSWORD }).expect(200);
    const rows = await waitFor(
      async () => (await ctx.deps.db.query("SELECT 1 FROM usage_events WHERE user_id = $1 AND kind = 'login'", [id])).rows,
      (r) => r.length > 0,
    );
    expect(rows).toHaveLength(1);
  });
});

describe('US55/D4 — admin sem 2FA precisa configurar antes de entrar', () => {
  async function makeAdmin() {
    const { id } = await registerAndLogin(ctx, { email: 'admin@email.com' });
    await ctx.deps.db.query("UPDATE users SET role = 'admin' WHERE id = $1", [id]);
    return id;
  }

  it('login devolve token de configuração; setup + enable entregam a sessão completa', async () => {
    const id = await makeAdmin();
    const login = await api().post('/api/v1/auth/login').send({ email: 'admin@email.com', password: PASSWORD }).expect(200);
    expect(login.body.data).toEqual({ mfaSetupRequired: true, mfaToken: expect.any(String) });
    const setupToken = login.body.data.mfaToken as string;
    // o token de configuração não abre o resto da API nem o status do 2FA
    await api().get('/api/v1/me').set(auth(setupToken)).expect(401);
    await api().get('/api/v1/me/mfa/status').set(auth(setupToken)).expect(401);
    await api().post('/api/v1/auth/mfa/verify').send({ mfaToken: setupToken, code: '123456' }).expect(401);

    const setup = await api().post('/api/v1/me/mfa/setup').set(auth(setupToken)).expect(200);
    const enable = await api()
      .post('/api/v1/me/mfa/enable')
      .set(auth(setupToken))
      .send({ code: codeAt(setup.body.data.secret, ctx.now.value) })
      .expect(200);
    expect(enable.body.data.session).toMatchObject({ token: expect.any(String), user: { id, role: 'admin', mfaEnabled: true } });
    const status = await api().get('/api/v1/me/mfa/status').set(auth(enable.body.data.session.token)).expect(200);
    expect(status.body.data).toMatchObject({ enabled: true, required: true });
    // depois de ativado, o token de configuração deixa de valer
    await api().post('/api/v1/me/mfa/setup').set(auth(setupToken)).expect(401);
  });

  it('usuário comum com 2FA ativo não recebe sessão no enable (já tem uma)', async () => {
    const { token } = await registerAndLogin(ctx);
    const setup = await api().post('/api/v1/me/mfa/setup').set(auth(token)).expect(200);
    const res = await api()
      .post('/api/v1/me/mfa/enable')
      .set(auth(token))
      .send({ code: codeAt(setup.body.data.secret, ctx.now.value) })
      .expect(200);
    expect(res.body.data.session).toBeUndefined();
  });

  it('token de configuração de usuário comum não é aceito', async () => {
    const { id } = await registerAndLogin(ctx);
    const fake = jwt.sign({ tv: 0, purpose: 'mfa_setup' }, ctx.deps.config.JWT_SECRET, { subject: id, expiresIn: '5m' });
    await api().post('/api/v1/me/mfa/setup').set(auth(fake)).expect(401);
  });

  it('admin não pode desligar o 2FA', async () => {
    const id = await makeAdmin();
    const login = await api().post('/api/v1/auth/login').send({ email: 'admin@email.com', password: PASSWORD }).expect(200);
    const setup = await api().post('/api/v1/me/mfa/setup').set(auth(login.body.data.mfaToken)).expect(200);
    const secret = setup.body.data.secret as string;
    const enable = await api()
      .post('/api/v1/me/mfa/enable')
      .set(auth(login.body.data.mfaToken))
      .send({ code: codeAt(secret, ctx.now.value) })
      .expect(200);
    advance(60_000);
    const res = await api()
      .post('/api/v1/me/mfa/disable')
      .set(auth(enable.body.data.session.token))
      .send({ password: PASSWORD, code: codeAt(secret, ctx.now.value) })
      .expect(403);
    expect(res.body.error.code).toBe('forbidden');
    const { rows } = await ctx.deps.db.query('SELECT mfa_enabled_at FROM users WHERE id = $1', [id]);
    expect(rows[0].mfa_enabled_at).not.toBeNull();
  });
});

describe('A-03/US54 — aparelhos conectados (/me/sessions)', () => {
  it('lista as sessões marcando a atual, com o rótulo do aparelho', async () => {
    const { token } = await registerAndLogin(ctx);
    await api()
      .post('/api/v1/auth/login')
      .set('User-Agent', 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile')
      .send({ email: EMAIL, password: PASSWORD })
      .expect(200);
    const res = await api().get('/api/v1/me/sessions').set(auth(token)).expect(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    expect(res.body.data.map((s: { deviceLabel: string }) => s.deviceLabel)).toContain('Android · Chrome');
    expect(res.body.data[0]).toEqual({
      id: expect.any(String),
      deviceLabel: expect.any(String),
      createdAt: expect.any(String),
      lastSeenAt: expect.any(String),
      current: expect.any(Boolean),
    });
  });

  it('encerrar um aparelho derruba o token dele, não o atual', async () => {
    const { token, id } = await registerAndLogin(ctx);
    const other = (await api().post('/api/v1/auth/login').set('X-Device-Label', 'Tablet').send({ email: EMAIL, password: PASSWORD })).body
      .data.token as string;
    const list = await api().get('/api/v1/me/sessions').set(auth(token)).expect(200);
    const target = list.body.data.find((s: { deviceLabel: string }) => s.deviceLabel === 'Tablet');
    await api().delete(`/api/v1/me/sessions/${target.id}`).set(auth(token)).expect(204);
    await api().get('/api/v1/me').set(auth(other)).expect(401);
    await api().get('/api/v1/me').set(auth(token)).expect(200);
    // já encerrada → 404
    await api().delete(`/api/v1/me/sessions/${target.id}`).set(auth(token)).expect(404);
    await waitFor(
      () => auditActions(id),
      (r) => r.some((a) => a.action === 'session.revoked'),
    );
  });

  it('não encerra sessão de outra pessoa; id inválido → 422', async () => {
    const a = await registerAndLogin(ctx);
    const b = await registerAndLogin(ctx, { email: 'b@email.com' });
    const bs = await api().get('/api/v1/me/sessions').set(auth(b.token)).expect(200);
    await api().delete(`/api/v1/me/sessions/${bs.body.data[0].id}`).set(auth(a.token)).expect(404);
    await api().get('/api/v1/me').set(auth(b.token)).expect(200);
    await api().delete('/api/v1/me/sessions/nao-e-uuid').set(auth(a.token)).expect(422);
  });

  it('encerrar todos os outros mantém só a sessão atual', async () => {
    const { token } = await registerAndLogin(ctx);
    const others: string[] = [];
    for (let i = 0; i < 3; i++)
      others.push((await api().post('/api/v1/auth/login').send({ email: EMAIL, password: PASSWORD })).body.data.token);
    const res = await api().post('/api/v1/me/sessions/revoke-others').set(auth(token)).expect(200);
    expect(res.body.data).toEqual({ revoked: 3 });
    for (const t of others) await api().get('/api/v1/me').set(auth(t)).expect(401);
    const list = await api().get('/api/v1/me/sessions').set(auth(token)).expect(200);
    expect(list.body.data).toEqual([expect.objectContaining({ current: true })]);
  });

  it('token antigo sem sessão (sid) continua válido e encerra todas as sessões', async () => {
    const { id } = await registerAndLogin(ctx);
    const legacy = signAccessToken(ctx.deps.config.JWT_SECRET, { id, role: 'user', tokenVersion: 0 });
    const res = await api().post('/api/v1/me/sessions/revoke-others').set(auth(legacy)).expect(200);
    expect(res.body.data.revoked).toBe(1);
    const list = await api().get('/api/v1/me/sessions').set(auth(legacy)).expect(200);
    expect(list.body.data).toEqual([]);
  });

  it('atualiza last_seen_at de sessão parada há mais de 10 min', async () => {
    const { token, id } = await registerAndLogin(ctx);
    await ctx.deps.db.query("UPDATE sessions SET last_seen_at = now() - interval '1 hour' WHERE user_id = $1", [id]);
    await api().get('/api/v1/me').set(auth(token)).expect(200);
    const { rows } = await ctx.deps.db.query<{ recent: boolean }>(
      "SELECT last_seen_at > now() - interval '1 minute' AS recent FROM sessions WHERE user_id = $1",
      [id],
    );
    expect(rows[0]!.recent).toBe(true);
  });

  it('trocar a senha encerra todas as sessões e cria uma nova', async () => {
    const { token, id } = await registerAndLogin(ctx);
    await api().post('/api/v1/auth/login').send({ email: EMAIL, password: PASSWORD }).expect(200);
    const res = await api()
      .post('/api/v1/me/password')
      .set(auth(token))
      .send({ currentPassword: PASSWORD, newPassword: 'Trocada99' })
      .expect(200);
    const { rows } = await ctx.deps.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM sessions WHERE user_id = $1 AND revoked_at IS NULL',
      [id],
    );
    expect(rows[0]!.n).toBe(1);
    const list = await api().get('/api/v1/me/sessions').set(auth(res.body.data.token)).expect(200);
    expect(list.body.data).toEqual([expect.objectContaining({ current: true })]);
  });

  it('sessão apagada do banco derruba o token', async () => {
    const { token, id } = await registerAndLogin(ctx);
    await ctx.deps.db.query('DELETE FROM sessions WHERE user_id = $1', [id]);
    await api().get('/api/v1/me').set(auth(token)).expect(401);
  });
});
