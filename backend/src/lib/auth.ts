import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Queryable } from '../db/pool.js';
import { AppError, unauthorized } from './errors.js';

export type Role = 'user' | 'admin';
export interface AuthUser {
  id: string;
  role: Role;
  /** A-03 — sessão (aparelho) do token; ausente em tokens antigos. */
  sessionId?: string;
  mfaEnabled: boolean;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

interface AccessClaims {
  sub: string;
  role: Role;
  tv: number;
  sid?: string;
  purpose: 'access';
}

/** A-08 — token curto entre a senha e o código do 2FA (`mfa`) ou para ativar o 2FA obrigatório do admin (`mfa_setup`). */
interface MfaClaims {
  sub: string;
  tv: number;
  purpose: 'mfa' | 'mfa_setup';
}
const MFA_TTL = '5m';

const ACCESS_TTL = '30d';

export function signAccessToken(secret: string, user: { id: string; role: Role; tokenVersion: number }, sessionId?: string): string {
  const claims: Omit<AccessClaims, 'sub'> = {
    role: user.role,
    tv: user.tokenVersion,
    purpose: 'access',
    ...(sessionId ? { sid: sessionId } : {}),
  };
  return jwt.sign(claims, secret, { subject: user.id, expiresIn: ACCESS_TTL, algorithm: 'HS256' });
}

export function decodeAccessToken(secret: string, token: string): AccessClaims | null {
  try {
    const claims = jwt.verify(token, secret, { algorithms: ['HS256'] }) as AccessClaims;
    return claims.purpose === 'access' ? claims : null;
  } catch {
    return null;
  }
}

export function signMfaToken(secret: string, user: { id: string; tokenVersion: number }, purpose: MfaClaims['purpose']): string {
  return jwt.sign({ tv: user.tokenVersion, purpose }, secret, { subject: user.id, expiresIn: MFA_TTL, algorithm: 'HS256' });
}

export function decodeMfaToken(secret: string, token: string, purpose: MfaClaims['purpose']): MfaClaims | null {
  try {
    const claims = jwt.verify(token, secret, { algorithms: ['HS256'] }) as MfaClaims;
    return claims.purpose === purpose ? claims : null;
  } catch {
    return null;
  }
}

function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : null;
}

/** Autentica o token e confere a versão (senha trocada invalida sessões antigas). */
export async function authenticate(db: Queryable, secret: string, token: string): Promise<AuthUser | null> {
  const claims = decodeAccessToken(secret, token);
  if (!claims) return null;
  const { rows } = await db.query<{ role: Role; token_version: number; mfa_enabled_at: Date | null }>(
    'SELECT role, token_version, mfa_enabled_at FROM users WHERE id = $1',
    [claims.sub],
  );
  const row = rows[0];
  if (!row || row.token_version !== claims.tv) return null;
  if (claims.sid) {
    // A-03 — sessão revogada derruba o token; last_seen_at é atualizado no máximo a cada 10 min
    const { rows: ss } = await db.query<{ revoked_at: Date | null }>(
      `UPDATE sessions SET last_seen_at = now()
        WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND last_seen_at < now() - interval '10 minutes'
        RETURNING revoked_at`,
      [claims.sid, claims.sub],
    );
    if (!ss[0]) {
      const { rows: cur } = await db.query<{ revoked_at: Date | null }>('SELECT revoked_at FROM sessions WHERE id = $1 AND user_id = $2', [
        claims.sid,
        claims.sub,
      ]);
      if (!cur[0] || cur[0].revoked_at) return null;
    }
  }
  return { id: claims.sub, role: row.role, sessionId: claims.sid, mfaEnabled: row.mfa_enabled_at !== null };
}

/** B-01 — só administradores (com 2FA ativo). 401 sem login, 403 sem permissão. */
export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  const user = req.user;
  if (!user) return next(unauthorized());
  if (user.role !== 'admin') return next(new AppError(403, 'forbidden', 'Acesso restrito a administradores'));
  if (!user.mfaEnabled) return next(new AppError(403, 'mfa_required', 'Ative a verificação em duas etapas para usar o painel'));
  next();
}

export function authMiddleware(db: Queryable, secret: string, opts: { optional?: boolean } = {}) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    // Já autenticado por um middleware anterior (ex.: o opcional da API inteira)
    if (req.user) return next();
    const token = bearer(req);
    if (!token) {
      if (opts.optional) return next();
      return next(unauthorized());
    }
    const user = await authenticate(db, secret, token);
    if (!user) return next(unauthorized('Sessão inválida ou expirada'));
    req.user = user;
    next();
  };
}

export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
