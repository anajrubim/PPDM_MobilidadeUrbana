import type { Logger } from 'pino';
import type { Queryable } from '../db/pool.js';

export type UsageKind = 'line_search' | 'line_view' | 'stop_view' | 'plan' | 'login' | 'qr_scan' | 'voice_search';

/** US35 — registra um evento de uso sem atrasar a resposta; erro só vai para o log. */
export function trackUsage(
  db: Queryable,
  logger: Logger,
  e: { userId?: string | null; kind: UsageKind; lineId?: number | null; stopId?: number | null; at?: Date },
): void {
  db.query('INSERT INTO usage_events (user_id, kind, line_id, stop_id, created_at) VALUES ($1, $2, $3, $4, COALESCE($5, now()))', [
    e.userId ?? null,
    e.kind,
    e.lineId ?? null,
    e.stopId ?? null,
    e.at ?? null,
  ]).catch((err: unknown) => logger.warn({ err, kind: e.kind }, 'falha ao registrar uso'));
}
