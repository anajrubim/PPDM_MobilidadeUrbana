import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { withTransaction } from '../../db/pool.js';
import { currentUser } from '../../lib/auth.js';
import { AppError, badRequest, notFound } from '../../lib/errors.js';
import { haversine } from '../../lib/geo.js';
import { dbId, parse } from '../../lib/http.js';
import { walkMinutes } from '../planner/planner.js';
import type { Services } from '../realtime/services.js';
import { clockFor, predictedArrivals } from '../realtime/simulation.js';
import type { Network, NetworkCache } from '../transit/network.js';
import { cleanText } from '../community/text.js';

/** US52 — rotas personalizadas: sequência de paradas escolhida pelo usuário. */
export const MAX_ROUTES = 20;
export const MIN_ROUTE_STOPS = 2;
export const MAX_ROUTE_STOPS = 15;
/** Acima disso, entre duas paradas sem linha direta, a rota sugere ônibus em vez de caminhada (só informa). */
const LONG_WALK_M = 1500;

const bodySchema = z.object({
  name: cleanText(60).refine((v): v is string => !!v, 'Dê um nome à rota'),
  stopIds: z
    .array(dbId)
    .min(MIN_ROUTE_STOPS, `Escolha ao menos ${MIN_ROUTE_STOPS} paradas`)
    .max(MAX_ROUTE_STOPS, `No máximo ${MAX_ROUTE_STOPS} paradas`)
    .refine((ids) => ids.every((id, i) => i === 0 || ids[i - 1] !== id), 'A mesma parada não pode se repetir em seguida'),
});

type Segment =
  | {
      type: 'bus';
      fromStopId: number;
      toStopId: number;
      line: { id: number; code: string; name: string; color: string };
      rideMin: number;
      nextDepartures: { at: string; inMin: number }[];
    }
  | { type: 'walk'; fromStopId: number; toStopId: number; distanceM: number; durationMin: number; long: boolean };

/** Para cada par de paradas: linha direta (a mais rápida, com próximos horários) ou caminhada. */
export function routeSegments(
  net: Network,
  stopIds: number[],
  now: Date,
  extra?: Map<number, number>,
): { segments: Segment[]; totalMin: number } {
  const c = clockFor(now);
  const segments: Segment[] = [];
  let total = 0;
  for (let i = 1; i < stopIds.length; i++) {
    const a = stopIds[i - 1]!;
    const b = stopIds[i]!;
    let best: { line: (typeof net.lines)[number]; ride: number } | null = null;
    for (const line of net.linesByStop.get(a) ?? []) {
      if (line.status !== 'active') continue;
      const ia = line.stops.findIndex((s) => s.stopId === a);
      const ib = line.stops.findIndex((s, k) => k > ia && s.stopId === b);
      if (ia < 0 || ib < 0) continue;
      const ride = line.stops[ib]!.offsetMin - line.stops[ia]!.offsetMin;
      if (!best || ride < best.ride) best = { line, ride };
    }
    if (best) {
      const next = predictedArrivals(best.line, a, c, 3, extra).map((p) => ({ at: p.at, inMin: p.inMin }));
      segments.push({
        type: 'bus',
        fromStopId: a,
        toStopId: b,
        line: { id: best.line.id, code: best.line.code, name: best.line.name, color: best.line.color },
        rideMin: best.ride,
        nextDepartures: next,
      });
      total += best.ride + (next[0]?.inMin ?? 0);
    } else {
      const sa = net.stops.get(a)!;
      const sb = net.stops.get(b)!;
      const m = haversine([sa.lat, sa.lng], [sb.lat, sb.lng]);
      const min = walkMinutes(m);
      segments.push({ type: 'walk', fromStopId: a, toStopId: b, distanceM: Math.round(m * 1.25), durationMin: min, long: m > LONG_WALK_M });
      total += min;
    }
  }
  return { segments, totalMin: total };
}

interface RouteRow {
  id: string;
  name: string;
  created_at: Date;
  updated_at: Date;
  stop_ids: number[];
}

export function customRouteRoutes(deps: Deps, cache: NetworkCache, services: Services): Router {
  const { db, clock } = deps;
  const r = Router();
  const uuid = z.uuid('Id inválido');

  const dto = async (row: RouteRow, detail: boolean) => {
    const net = await cache.get();
    const stops = row.stop_ids.flatMap((id) => {
      const s = net.stops.get(id);
      return s ? [{ id: s.id, code: s.code, name: s.name, lat: s.lat, lng: s.lng }] : [];
    });
    const base = { id: row.id, name: row.name, stops, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString() };
    if (!detail) return base;
    const now = clock();
    return {
      ...base,
      ...routeSegments(
        net,
        stops.map((s) => s.id),
        now,
        await services.alerts.extraDelay(now),
      ),
    };
  };

  const select = `SELECT r.id, r.name, r.created_at, r.updated_at,
                         COALESCE(array_agg(s.stop_id ORDER BY s.seq) FILTER (WHERE s.stop_id IS NOT NULL), '{}') AS stop_ids
                    FROM custom_routes r LEFT JOIN custom_route_stops s ON s.route_id = r.id`;

  const validateStops = async (ids: number[]) => {
    const net = await cache.get();
    const missing = ids.find((id) => !net.stops.has(id));
    if (missing) throw badRequest(`Parada ${missing} não encontrada`);
  };

  r.get('/routes', async (req, res) => {
    const { rows } = await db.query<RouteRow>(`${select} WHERE r.user_id = $1 GROUP BY r.id ORDER BY r.updated_at DESC`, [
      currentUser(req).id,
    ]);
    res.json({ data: await Promise.all(rows.map((row) => dto(row, false))) });
  });

  r.get('/routes/:id', async (req, res) => {
    const { rows } = await db.query<RouteRow>(`${select} WHERE r.id = $1 AND r.user_id = $2 GROUP BY r.id`, [
      parse(uuid, req.params.id),
      currentUser(req).id,
    ]);
    if (!rows[0]) throw notFound('Rota');
    res.json({ data: await dto(rows[0], true) });
  });

  r.post('/routes', async (req, res) => {
    const body = parse(bodySchema, req.body);
    await validateStops(body.stopIds);
    const userId = currentUser(req).id;
    const id = await withTransaction(db, async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`routes:${userId}`]);
      const { rows: n } = await c.query<{ n: number }>('SELECT count(*)::int AS n FROM custom_routes WHERE user_id = $1', [userId]);
      if (n[0]!.n >= MAX_ROUTES) throw new AppError(409, 'too_many_routes', `Você pode salvar até ${MAX_ROUTES} rotas`);
      const { rows } = await c.query<{ id: string }>('INSERT INTO custom_routes (user_id, name) VALUES ($1, $2) RETURNING id', [
        userId,
        body.name,
      ]);
      const rid = rows[0]!.id;
      await c.query(
        'INSERT INTO custom_route_stops (route_id, stop_id, seq) SELECT $1, x.id, x.ord FROM unnest($2::int[]) WITH ORDINALITY AS x(id, ord)',
        [rid, body.stopIds],
      );
      return rid;
    });
    const { rows } = await db.query<RouteRow>(`${select} WHERE r.id = $1 GROUP BY r.id`, [id]);
    res.status(201).json({ data: await dto(rows[0]!, true) });
  });

  r.put('/routes/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const body = parse(bodySchema, req.body);
    await validateStops(body.stopIds);
    const userId = currentUser(req).id;
    await withTransaction(db, async (c) => {
      const { rowCount } = await c.query('UPDATE custom_routes SET name = $3, updated_at = now() WHERE id = $1 AND user_id = $2', [
        id,
        userId,
        body.name,
      ]);
      if (!rowCount) throw notFound('Rota');
      await c.query('DELETE FROM custom_route_stops WHERE route_id = $1', [id]);
      await c.query(
        'INSERT INTO custom_route_stops (route_id, stop_id, seq) SELECT $1, x.id, x.ord FROM unnest($2::int[]) WITH ORDINALITY AS x(id, ord)',
        [id, body.stopIds],
      );
    });
    const { rows } = await db.query<RouteRow>(`${select} WHERE r.id = $1 GROUP BY r.id`, [id]);
    res.json({ data: await dto(rows[0]!, true) });
  });

  r.delete('/routes/:id', async (req, res) => {
    const { rowCount } = await db.query('DELETE FROM custom_routes WHERE id = $1 AND user_id = $2', [
      parse(uuid, req.params.id),
      currentUser(req).id,
    ]);
    if (!rowCount) throw notFound('Rota');
    res.status(204).end();
  });

  return r;
}
