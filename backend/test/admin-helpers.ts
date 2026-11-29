import request from 'supertest';
import { hotp, stepOf } from '../src/lib/totp.js';
import { auth, registerAndLogin, type TestContext } from './helpers.js';

export const ADMIN_PASSWORD = 'Senha@123';

export interface AdminSession {
  token: string;
  id: string;
  email: string;
  secret: string;
  recoveryCodes: string[];
}

/**
 * Administrador pelo fluxo real: cadastro → papel admin no banco → login (token de configuração do 2FA)
 * → /me/mfa/setup → /me/mfa/enable com o código TOTP calculado do segredo → sessão completa.
 */
export async function adminLogin(ctx: TestContext, overrides: Partial<{ name: string; email: string }> = {}): Promise<AdminSession> {
  const email = overrides.email ?? 'admin@email.com';
  const { id } = await registerAndLogin(ctx, { name: overrides.name ?? 'Ana Gestora', email, password: ADMIN_PASSWORD });
  await ctx.deps.db.query("UPDATE users SET role = 'admin' WHERE id = $1", [id]);
  const login = await request(ctx.app).post('/api/v1/auth/login').send({ email, password: ADMIN_PASSWORD }).expect(200);
  if (!login.body.data.mfaSetupRequired) throw new Error('admin sem 2FA deveria receber mfaSetupRequired');
  const setupToken: string = login.body.data.mfaToken;
  const setup = await request(ctx.app).post('/api/v1/me/mfa/setup').set(auth(setupToken)).expect(200);
  const secret: string = setup.body.data.secret;
  const enable = await request(ctx.app)
    .post('/api/v1/me/mfa/enable')
    .set(auth(setupToken))
    .send({ code: hotp(secret, stepOf(ctx.deps.clock())) })
    .expect(200);
  return { token: enable.body.data.session.token, id, email, secret, recoveryCodes: enable.body.data.recoveryCodes };
}

/** Admin que ainda não ativou o 2FA: token de acesso válido (do cadastro), mas papel admin sem MFA. */
export async function adminWithoutMfa(ctx: TestContext, email = 'semmfa@email.com'): Promise<{ token: string; id: string }> {
  const u = await registerAndLogin(ctx, { name: 'Bruno Sem MFA', email });
  await ctx.deps.db.query("UPDATE users SET role = 'admin' WHERE id = $1", [u.id]);
  return u;
}

/** Usuário comum. */
export function userLogin(ctx: TestContext, email = 'usuario@email.com', name = 'Carla Souza') {
  return registerAndLogin(ctx, { name, email });
}

/** Linhas de auditoria (mais recentes primeiro). */
export async function auditRows(ctx: TestContext, actionPrefix = 'admin.') {
  const { rows } = await ctx.deps.db.query<{
    action: string;
    entity: string;
    entity_id: string | null;
    details: Record<string, unknown>;
    actor_id: string | null;
  }>('SELECT action, entity, entity_id, details, actor_id FROM audit_log WHERE action LIKE $1 ORDER BY id DESC', [`${actionPrefix}%`]);
  return rows;
}

/** Garante que nada sensível foi parar na auditoria (RF63): chaves sensíveis só como "[omitido]" e nenhum valor proibido. */
export function expectNoSecrets(rows: { details: unknown }[], forbiddenValues: string[] = []) {
  const SENSITIVE = /(pass|senha|token|secret|hash|totp|recovery)|^(code|number|numero|cardnumber)$/i;
  const walk = (v: unknown, at: string): void => {
    if (v === null || typeof v !== 'object') return;
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (SENSITIVE.test(k) && val !== '[omitido]') throw new Error(`auditoria contém campo sensível ${at}.${k}`);
      walk(val, `${at}.${k}`);
    }
  };
  rows.forEach((r, i) => walk(r.details, `[${i}]`));
  const text = JSON.stringify(rows.map((r) => r.details));
  for (const bad of [ADMIN_PASSWORD, ...forbiddenValues]) {
    if (bad && text.includes(bad)) throw new Error(`auditoria contém valor sensível: ${bad}`);
  }
}

/** Todas as rotas do painel (enumeradas dos routers em src/modules/admin). */
export const ADMIN_ROUTES: [method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string][] = [
  ['get', '/lines'],
  ['get', '/lines/1'],
  ['post', '/lines'],
  ['put', '/lines/1'],
  ['get', '/lines/1/impact'],
  ['delete', '/lines/1'],
  ['get', '/stops'],
  ['post', '/stops'],
  ['put', '/stops/1'],
  ['delete', '/stops/1'],
  ['get', '/stops/qr-sheet?ids=1'],
  ['get', '/stops/1/qr'],
  ['post', '/import/csv'],
  ['get', '/import/templates/paradas.csv'],
  ['get', '/maintenance'],
  ['post', '/maintenance'],
  ['put', '/maintenance/1'],
  ['delete', '/maintenance/1'],
  ['post', '/announcements/preview'],
  ['post', '/announcements'],
  ['get', '/announcements'],
  ['get', '/fares'],
  ['post', '/fares'],
  ['put', '/fares/1'],
  ['get', '/overview'],
  ['get', '/reports/usage'],
  ['get', '/reports/ratings'],
  ['get', '/moderation/reports'],
  ['patch', '/moderation/reports/00000000-0000-0000-0000-000000000000'],
  ['get', '/moderation/photos'],
  ['patch', '/moderation/photos/00000000-0000-0000-0000-000000000000'],
  ['get', '/moderation/suggestions'],
  ['patch', '/moderation/suggestions/00000000-0000-0000-0000-000000000000'],
  ['get', '/audit'],
];
