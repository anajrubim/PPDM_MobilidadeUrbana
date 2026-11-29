import type { Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import type { Queryable } from '../../db/pool.js';
import { audit, clientIp } from '../../lib/audit.js';
import { haversine } from '../../lib/geo.js';
import { notify } from '../notifications/service.js';
import type { Network } from '../transit/network.js';

/** RF63 — toda ação administrativa vai para a auditoria (aguardada: a resposta só sai depois do registro). */
export function adminAudit(
  deps: Deps,
  req: Request,
  action: string,
  entity: string,
  entityId?: string | number | null,
  details?: Record<string, unknown>,
) {
  return audit(
    deps.db,
    { actorId: req.user?.id ?? null, action: `admin.${action}`, entity, entityId, details, ip: clientIp(req) },
    deps.logger,
  );
}

export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato HH:MM');
export const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Cor no formato #RRGGBB');
export const SERVICE_TYPES = ['normal', 'executivo', 'noturno', 'expresso'] as const;

/** Raio para considerar que uma linha nova "passa perto" de quem usa a região (RF75). */
export const NEW_LINE_RADIUS_M = 800;

/**
 * RF75 — avisa quem tem favorita, alerta de proximidade ou viagem nos últimos 60 dias com parada a até 800 m
 * de alguma parada da linha nova. Respeita a preferência de avisos de serviço e não repete (dedupeKey).
 */
export async function notifyNewLine(deps: Deps, db: Queryable, net: Network, lineId: number, at: Date): Promise<number> {
  const line = net.lineById.get(lineId);
  if (!line || line.status !== 'active') return 0;
  const lineStops = line.stops.map((ls) => net.stops.get(ls.stopId)!).filter(Boolean);
  const near = [...net.stops.values()]
    .filter((s) => lineStops.some((ls) => haversine([s.lat, s.lng], [ls.lat, ls.lng]) <= NEW_LINE_RADIUS_M))
    .map((s) => s.id);
  if (!near.length) return 0;
  const { rows } = await db.query<{ user_id: string }>(
    `SELECT DISTINCT x.user_id FROM (
        SELECT f.user_id FROM favorites f JOIN line_stops ls ON ls.line_id = f.line_id WHERE ls.stop_id = ANY($1::int[]) AND f.line_id <> $2
        UNION SELECT user_id FROM proximity_alerts WHERE stop_id = ANY($1::int[]) AND active
        UNION SELECT user_id FROM trips WHERE (origin_stop_id = ANY($1::int[]) OR dest_stop_id = ANY($1::int[]))
                                       AND created_at > $3::timestamptz - interval '60 days'
     ) x JOIN users u ON u.id = x.user_id WHERE u.notify_service_alerts`,
    [near, lineId, at],
  );
  let sent = 0;
  for (const { user_id } of rows) {
    const created = await notify(db, deps.push, {
      userId: user_id,
      type: 'system',
      title: `Nova linha ${line.code} na sua região`,
      body: `${line.name}: ${line.origin} ⇄ ${line.destination}. Veja horários e trajeto no app.`,
      lineId,
      data: { kind: 'new_line' },
      dedupeKey: `newline:${lineId}`,
      at,
    });
    if (created) sent++;
  }
  return sent;
}
