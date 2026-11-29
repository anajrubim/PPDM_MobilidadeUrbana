import type { Request } from 'express';
import type { Queryable } from '../../db/pool.js';
import { signAccessToken } from '../../lib/auth.js';
import { toPublicUser, type UserRow } from './user-repo.js';

/** A-03 — rótulo legível do aparelho a partir do User-Agent (sem guardar o texto bruto). */
export function deviceLabel(req: Request): string {
  const ua = String(req.headers['user-agent'] ?? '');
  const explicit = req.headers['x-device-label'];
  if (typeof explicit === 'string' && explicit.trim())
    return (
      explicit
        .replace(/[^\p{L}\p{N} ._()-]/gu, '')
        .trim()
        .slice(0, 60) || 'Aparelho'
    );
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iOS/i.test(ua)
      ? 'iPhone'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS/i.test(ua)
          ? 'Mac'
          : /Linux/i.test(ua)
            ? 'Linux'
            : '';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : /okhttp|Expo/i.test(ua)
            ? 'App'
            : '';
  return [os, browser].filter(Boolean).join(' · ') || 'Aparelho';
}

/** US54 — cada login cria uma sessão; o token carrega o `sid`. */
export async function issueSession(db: Queryable, secret: string, user: UserRow, req: Request) {
  const { rows } = await db.query<{ id: string }>('INSERT INTO sessions (user_id, device_label) VALUES ($1, $2) RETURNING id', [
    user.id,
    deviceLabel(req),
  ]);
  const sid = rows[0]!.id;
  return {
    token: signAccessToken(secret, { id: user.id, role: user.role, tokenVersion: user.token_version }, sid),
    user: toPublicUser(user),
  };
}
