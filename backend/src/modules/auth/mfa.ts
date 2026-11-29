import { createHash, randomBytes } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import type { Queryable } from '../../db/pool.js';
import { withTransaction } from '../../db/pool.js';
import { audit, clientIp } from '../../lib/audit.js';
import { authenticate, decodeMfaToken } from '../../lib/auth.js';
import { AppError, badRequest, unauthorized } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { verifyPassword } from '../../lib/password.js';
import { decryptSecret, encryptSecret } from '../../lib/secret-box.js';
import { generateSecret, otpauthUrl, verifyTotp } from '../../lib/totp.js';
import { issueSession } from './sessions.js';
import { findUserById, toPublicUser, type UserRow } from './user-repo.js';

// US55 — 2FA: 5 tentativas erradas em 5 min por usuário e por IP (contadas na auditoria, que já é clock-independente)
export const MFA_MAX_FAILURES = 5;
const WINDOW = "interval '5 minutes'";

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const normalizeRecovery = (v: string) => v.replace(/[\s-]/g, '').toLowerCase();

export async function assertMfaNotLocked(db: Queryable, userId: string, ip: string | null): Promise<void> {
  const { rows } = await db.query<{ by_user: number; by_ip: number }>(
    `SELECT count(*) FILTER (WHERE actor_id = $1)::int AS by_user, count(*) FILTER (WHERE ip IS NOT DISTINCT FROM $2)::int AS by_ip
       FROM audit_log WHERE action = 'mfa.failed' AND created_at > now() - ${WINDOW}`,
    [userId, ip],
  );
  if ((rows[0]?.by_user ?? 0) >= MFA_MAX_FAILURES || (ip && (rows[0]?.by_ip ?? 0) >= MFA_MAX_FAILURES * 4)) {
    throw new AppError(429, 'rate_limited', 'Muitas tentativas de código. Aguarde 5 minutos.');
  }
}

/**
 * Confere código TOTP ou código de recuperação (uso único). Registra falhas na auditoria.
 * Devolve true se aceito.
 */
export async function checkSecondFactor(
  deps: Deps,
  user: UserRow,
  input: { code?: string | undefined; recoveryCode?: string | undefined },
  ip: string | null,
): Promise<boolean> {
  const { db, config, clock, logger } = deps;
  await assertMfaNotLocked(db, user.id, ip);
  let ok = false;
  if (input.code && user.mfa_secret_enc) {
    const step = verifyTotp(decryptSecret(user.mfa_secret_enc, config.MFA_ENC_KEY), input.code, clock(), user.mfa_last_step);
    if (step !== null) {
      // Atualização condicional: duas requisições com o mesmo código não passam as duas
      const { rowCount } = await db.query(
        'UPDATE users SET mfa_last_step = $1 WHERE id = $2 AND (mfa_last_step IS NULL OR mfa_last_step < $1)',
        [step, user.id],
      );
      ok = rowCount === 1;
    }
  } else if (input.recoveryCode) {
    const { rowCount } = await db.query(
      'UPDATE mfa_recovery_codes SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL',
      [user.id, sha(normalizeRecovery(input.recoveryCode))],
    );
    ok = rowCount === 1;
    if (ok) await audit(db, { actorId: user.id, action: 'mfa.recovery_used', entity: 'user', entityId: user.id, ip }, logger);
  }
  if (!ok) await audit(db, { actorId: user.id, action: 'mfa.failed', entity: 'user', entityId: user.id, ip }, logger);
  return ok;
}

function newRecoveryCodes(): string[] {
  return Array.from({ length: 10 }, () => {
    const raw = randomBytes(5).toString('hex');
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

const codeSchema = z.string().regex(/^\d{6}$/, 'O código tem 6 números');

/** A-08 — /me/mfa/*. setup e enable também aceitam o token `mfa_setup` do admin que ainda não ativou o 2FA. */
export function mfaRoutes(deps: Deps): Router {
  const { db, config, clock, logger } = deps;
  const r = Router();

  const who = (allowSetupToken: boolean) => async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next(unauthorized());
    const full = await authenticate(db, config.JWT_SECRET, token);
    if (full) {
      req.user = full;
      return next();
    }
    if (allowSetupToken) {
      const claims = decodeMfaToken(config.JWT_SECRET, token, 'mfa_setup');
      const u = claims ? await findUserById(db, claims.sub) : undefined;
      if (u && claims && u.token_version === claims.tv && u.role === 'admin' && !u.mfa_enabled_at) {
        req.user = { id: u.id, role: u.role, mfaEnabled: false };
        (req as Request & { setupOnly?: boolean }).setupOnly = true;
        return next();
      }
    }
    next(unauthorized('Sessão inválida ou expirada'));
  };

  const load = async (id: string) => {
    const u = await findUserById(db, id);
    if (!u) throw unauthorized();
    return u;
  };

  r.post('/setup', who(true), async (req, res) => {
    const user = await load(req.user!.id);
    if (user.mfa_enabled_at) throw new AppError(409, 'mfa_already_enabled', 'A verificação em duas etapas já está ativa');
    const secret = generateSecret();
    await db.query('UPDATE users SET mfa_secret_enc = $1 WHERE id = $2', [encryptSecret(secret, config.MFA_ENC_KEY), user.id]);
    const url = otpauthUrl(user.email, secret);
    res.json({ data: { secret, otpauthUrl: url, qrDataUrl: await QRCode.toDataURL(url, { margin: 1, width: 240 }) } });
  });

  r.post('/enable', who(true), async (req, res) => {
    const { code } = parse(z.object({ code: codeSchema }), req.body);
    const user = await load(req.user!.id);
    if (user.mfa_enabled_at) throw new AppError(409, 'mfa_already_enabled', 'A verificação em duas etapas já está ativa');
    if (!user.mfa_secret_enc) throw badRequest('Comece pela configuração (setup)');
    const ip = clientIp(req);
    await assertMfaNotLocked(db, user.id, ip);
    const step = verifyTotp(decryptSecret(user.mfa_secret_enc, config.MFA_ENC_KEY), code, clock(), null);
    if (step === null) {
      await audit(db, { actorId: user.id, action: 'mfa.failed', entity: 'user', entityId: user.id, ip }, logger);
      throw new AppError(400, 'invalid_code', 'Código incorreto', [{ field: 'code', message: 'Código incorreto' }]);
    }
    const codes = newRecoveryCodes();
    const updated = await withTransaction(db, async (tx) => {
      const { rows } = await tx.query<UserRow>('UPDATE users SET mfa_enabled_at = now(), mfa_last_step = $2 WHERE id = $1 RETURNING *', [
        user.id,
        step,
      ]);
      await tx.query('DELETE FROM mfa_recovery_codes WHERE user_id = $1', [user.id]);
      for (const c of codes)
        await tx.query('INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES ($1, $2)', [user.id, sha(normalizeRecovery(c))]);
      return rows[0]!;
    });
    await audit(db, { actorId: user.id, action: 'mfa.enabled', entity: 'user', entityId: user.id, ip }, logger);
    // Admin que veio do login com o token de setup recebe a sessão completa agora
    const session = (req as Request & { setupOnly?: boolean }).setupOnly
      ? await issueSession(db, config.JWT_SECRET, updated, req)
      : undefined;
    res.json({ data: { recoveryCodes: codes, user: toPublicUser(updated), ...(session ? { session } : {}) } });
  });

  const confirm = z.object({ password: z.string().min(1, 'Informe a senha').max(128), code: codeSchema });

  r.post('/disable', who(false), async (req, res) => {
    const body = parse(confirm, req.body);
    const user = await load(req.user!.id);
    if (!user.mfa_enabled_at) throw new AppError(409, 'mfa_not_enabled', 'A verificação em duas etapas não está ativa');
    if (user.role === 'admin') throw new AppError(403, 'forbidden', 'Administradores não podem desativar o 2FA');
    if (!(await verifyPassword(body.password, user.password_hash)))
      throw new AppError(400, 'wrong_password', 'Senha incorreta', [{ field: 'password', message: 'Senha incorreta' }]);
    if (!(await checkSecondFactor(deps, user, { code: body.code }, clientIp(req))))
      throw new AppError(400, 'invalid_code', 'Código incorreto', [{ field: 'code', message: 'Código incorreto' }]);
    await db.query('UPDATE users SET mfa_enabled_at = NULL, mfa_secret_enc = NULL, mfa_last_step = NULL WHERE id = $1', [user.id]);
    await db.query('DELETE FROM mfa_recovery_codes WHERE user_id = $1', [user.id]);
    await audit(db, { actorId: user.id, action: 'mfa.disabled', entity: 'user', entityId: user.id, ip: clientIp(req) }, logger);
    res.status(204).end();
  });

  r.post('/recovery-codes', who(false), async (req, res) => {
    const body = parse(confirm, req.body);
    const user = await load(req.user!.id);
    if (!user.mfa_enabled_at) throw new AppError(409, 'mfa_not_enabled', 'A verificação em duas etapas não está ativa');
    if (!(await verifyPassword(body.password, user.password_hash)))
      throw new AppError(400, 'wrong_password', 'Senha incorreta', [{ field: 'password', message: 'Senha incorreta' }]);
    if (!(await checkSecondFactor(deps, user, { code: body.code }, clientIp(req))))
      throw new AppError(400, 'invalid_code', 'Código incorreto', [{ field: 'code', message: 'Código incorreto' }]);
    const codes = newRecoveryCodes();
    await withTransaction(db, async (tx) => {
      await tx.query('DELETE FROM mfa_recovery_codes WHERE user_id = $1', [user.id]);
      for (const c of codes)
        await tx.query('INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES ($1, $2)', [user.id, sha(normalizeRecovery(c))]);
    });
    await audit(db, { actorId: user.id, action: 'mfa.recovery_regenerated', entity: 'user', entityId: user.id, ip: clientIp(req) }, logger);
    res.json({ data: { recoveryCodes: codes } });
  });

  r.get('/status', who(false), async (req, res) => {
    const u = await load(req.user!.id);
    const { rows } = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM mfa_recovery_codes WHERE user_id = $1 AND used_at IS NULL',
      [u.id],
    );
    res.json({ data: { enabled: u.mfa_enabled_at !== null, required: u.role === 'admin', recoveryCodesLeft: rows[0]?.n ?? 0 } });
  });

  return r;
}
