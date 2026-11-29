import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { withTransaction, type Queryable } from '../../db/pool.js';
import { AppError, badRequest, notFound } from '../../lib/errors.js';
import { dbId, idParam, parse } from '../../lib/http.js';
import { notify } from '../notifications/service.js';
import type { NetworkCache } from '../transit/network.js';
import { normalize } from '../transit/routes.js';
import { adminAudit, hexColor, hhmm, notifyNewLine, SERVICE_TYPES } from './common.js';

/** US33 — validação da linha (também usada pela importação CSV, US34). */
export const lineStopsSchema = z
  .array(z.object({ stopId: dbId, offsetMin: z.number().int().min(0).max(600) }))
  .min(2, 'A linha precisa de pelo menos 2 paradas')
  .max(150)
  .superRefine((stops, ctx) => {
    if (stops[0] && stops[0].offsetMin !== 0)
      ctx.addIssue({ code: 'custom', path: [0, 'offsetMin'], message: 'A primeira parada tem 0 minutos' });
    for (let i = 1; i < stops.length; i++) {
      if (stops[i]!.stopId === stops[i - 1]!.stopId)
        ctx.addIssue({ code: 'custom', path: [i, 'stopId'], message: 'Parada repetida em seguida' });
      // Não decrescente: paradas muito próximas podem ter o mesmo minuto (arredondamento da rede existente)
      if (stops[i]!.offsetMin < stops[i - 1]!.offsetMin)
        ctx.addIssue({ code: 'custom', path: [i, 'offsetMin'], message: 'Os minutos precisam crescer ao longo do trajeto' });
    }
  });

export const lineSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, 'Informe o número')
      .max(10)
      .regex(/^[\p{L}\p{N}-]+$/u, 'Use letras, números ou hífen'),
    name: z.string().trim().min(2, 'Informe o nome').max(80),
    origin: z.string().trim().min(2, 'Informe a origem').max(80),
    destination: z.string().trim().min(2, 'Informe o destino').max(80),
    serviceType: z.enum(SERVICE_TYPES),
    color: hexColor,
    status: z.enum(['active', 'inactive']).default('active'),
    headwayMin: z.number().int().min(2, 'Intervalo mínimo de 2 min').max(240),
    firstDeparture: hhmm,
    lastDeparture: hhmm,
    stops: lineStopsSchema,
    shape: z
      .array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]))
      .max(5000)
      .optional(),
  })
  .refine((l) => l.firstDeparture <= l.lastDeparture, {
    message: 'A última saída precisa ser depois da primeira',
    path: ['lastDeparture'],
  });
export type LineInput = z.infer<typeof lineSchema>;

/** Grava (cria ou atualiza) uma linha completa dentro de uma transação. Devolve o id e se foi criada. */
export async function upsertLine(c: Queryable, input: LineInput, id?: number): Promise<{ id: number; created: boolean }> {
  const ids = [...new Set(input.stops.map((s) => s.stopId))];
  const { rows: found } = await c.query<{ id: number; lat: number; lng: number }>(
    'SELECT id, lat, lng FROM stops WHERE id = ANY($1::int[])',
    [ids],
  );
  const pos = new Map(found.map((s) => [s.id, [s.lat, s.lng] as [number, number]]));
  const missing = ids.find((i) => !pos.has(i));
  if (missing) throw badRequest(`Parada ${missing} não encontrada`);
  const shape = input.shape?.length ? input.shape : input.stops.map((s) => pos.get(s.stopId)!);
  const values = [
    input.code,
    input.name,
    input.origin,
    input.destination,
    input.serviceType,
    input.status,
    input.color.toUpperCase(),
    input.headwayMin,
    input.firstDeparture,
    input.lastDeparture,
    JSON.stringify(shape),
  ];
  let lineId: number;
  let created = false;
  try {
    if (id == null) {
      const { rows } = await c.query<{ id: number }>(
        `INSERT INTO lines (code, name, origin, destination, service_type, status, color, headway_min, first_departure, last_departure, shape)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        values,
      );
      lineId = rows[0]!.id;
      created = true;
    } else {
      const { rowCount } = await c.query(
        `UPDATE lines SET code=$1, name=$2, origin=$3, destination=$4, service_type=$5, status=$6, color=$7, headway_min=$8,
                first_departure=$9, last_departure=$10, shape=$11, updated_at=now() WHERE id = $12 AND archived_at IS NULL`,
        [...values, id],
      );
      if (!rowCount) throw notFound('Linha');
      lineId = id;
      await c.query('DELETE FROM line_stops WHERE line_id = $1', [lineId]);
    }
  } catch (err) {
    if ((err as { code?: string }).code === '23505')
      throw new AppError(409, 'line_code_taken', `Já existe uma linha com o número ${input.code}`);
    throw err;
  }
  await c.query(
    `INSERT INTO line_stops (line_id, stop_id, seq, offset_min)
     SELECT $1, x.stop_id, x.ord, x.off FROM unnest($2::int[], $3::int[]) WITH ORDINALITY AS x(stop_id, off, ord)`,
    [lineId, input.stops.map((s) => s.stopId), input.stops.map((s) => s.offsetMin)],
  );
  return { id: lineId, created };
}

export const stopSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Informe o código')
    .max(12)
    .regex(/^[\p{L}\p{N}-]+$/u, 'Use letras, números ou hífen'),
  name: z.string().trim().min(2, 'Informe o nome').max(80),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  zoneId: dbId.nullable().optional(),
});

interface AdminLineRow {
  id: number;
  code: string;
  name: string;
  origin: string;
  destination: string;
  service_type: string;
  status: string;
  color: string;
  headway_min: number;
  first_departure: string;
  last_departure: string;
  shape: [number, number][];
  archived_at: Date | null;
  updated_at: Date;
  stops_count: number;
}
const lineDto = (l: AdminLineRow) => ({
  id: l.id,
  code: l.code,
  name: l.name,
  origin: l.origin,
  destination: l.destination,
  serviceType: l.service_type,
  status: l.status,
  color: l.color,
  headwayMin: l.headway_min,
  firstDeparture: l.first_departure,
  lastDeparture: l.last_departure,
  archivedAt: l.archived_at?.toISOString() ?? null,
  updatedAt: l.updated_at.toISOString(),
  stopsCount: l.stops_count,
});

/** O que depende da linha: decide entre excluir de verdade ou arquivar. */
export async function lineImpact(db: Queryable, lineId: number) {
  const { rows } = await db.query<{
    favorites: number;
    trips: number;
    ratings: number;
    reports: number;
    proximity: number;
    alerts: number;
  }>(
    `SELECT (SELECT count(*)::int FROM favorites WHERE line_id = $1) AS favorites,
            (SELECT count(*)::int FROM trips WHERE line_id = $1 OR legs @> jsonb_build_array(jsonb_build_object('lineId', $1::int))) AS trips,
            (SELECT count(*)::int FROM line_ratings WHERE line_id = $1) AS ratings,
            (SELECT count(*)::int FROM reports WHERE line_id = $1) AS reports,
            (SELECT count(*)::int FROM proximity_alerts WHERE line_id = $1) AS proximity,
            (SELECT count(*)::int FROM service_alerts WHERE line_id = $1) AS alerts`,
    [lineId],
  );
  const r = rows[0]!;
  return { ...r, total: r.favorites + r.trips + r.ratings + r.reports + r.proximity + r.alerts };
}

export function adminLineRoutes(deps: Deps, cache: NetworkCache): Router {
  const { db, clock, logger } = deps;
  const r = Router();

  const afterWrite = async () => {
    await cache.reload();
  };

  // ---------- Linhas ----------
  r.get('/lines', async (req, res) => {
    const q = parse(
      z.object({
        q: z.string().max(60).optional(),
        status: z.enum(['active', 'inactive']).optional(),
        serviceType: z.enum(SERVICE_TYPES).optional(),
        archived: z.enum(['true', 'false']).default('false'),
      }),
      req.query,
    );
    const { rows } = await db.query<AdminLineRow>(
      `SELECT l.*, (SELECT count(*)::int FROM line_stops ls WHERE ls.line_id = l.id) AS stops_count FROM lines l
        WHERE ($1::text IS NULL OR l.status = $1) AND ($2::text IS NULL OR l.service_type = $2)
          AND (CASE WHEN $3 THEN l.archived_at IS NOT NULL ELSE l.archived_at IS NULL END)`,
      [q.status ?? null, q.serviceType ?? null, q.archived === 'true'],
    );
    const term = q.q ? normalize(q.q) : '';
    const list = rows
      .filter((l) => !term || normalize(`${l.code} ${l.name} ${l.origin} ${l.destination}`).includes(term))
      .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
    res.json({ data: list.map(lineDto), meta: { total: list.length } });
  });

  r.get('/lines/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { rows } = await db.query<AdminLineRow>(
      'SELECT l.*, (SELECT count(*)::int FROM line_stops ls WHERE ls.line_id = l.id) AS stops_count FROM lines l WHERE id = $1',
      [id],
    );
    if (!rows[0]) throw notFound('Linha');
    const { rows: stops } = await db.query<{ stop_id: number; offset_min: number; code: string; name: string; lat: number; lng: number }>(
      `SELECT ls.stop_id, ls.offset_min, s.code, s.name, s.lat, s.lng FROM line_stops ls JOIN stops s ON s.id = ls.stop_id
        WHERE ls.line_id = $1 ORDER BY ls.seq`,
      [id],
    );
    res.json({
      data: {
        ...lineDto(rows[0]),
        shape: rows[0].shape,
        stops: stops.map((s) => ({ stopId: s.stop_id, offsetMin: s.offset_min, code: s.code, name: s.name, lat: s.lat, lng: s.lng })),
      },
    });
  });

  r.post('/lines', async (req, res) => {
    const body = parse(lineSchema, req.body);
    const { id } = await withTransaction(db, (c) => upsertLine(c, body));
    const net = await cache.reload();
    await adminAudit(deps, req, 'line.created', 'line', id, { code: body.code, stops: body.stops.length });
    // RF75 — avisa quem usa a região (sem atrasar a resposta)
    notifyNewLine(deps, db, net, id, clock()).catch((err: unknown) => logger.error({ err }, 'falha ao avisar linha nova'));
    res.status(201).json({ data: { id } });
  });

  r.put('/lines/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const body = parse(lineSchema, req.body);
    await withTransaction(db, (c) => upsertLine(c, body, id));
    await afterWrite();
    await adminAudit(deps, req, 'line.updated', 'line', id, { code: body.code, stops: body.stops.length, status: body.status });
    res.json({ data: { id } });
  });

  r.get('/lines/:id/impact', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { rows } = await db.query('SELECT 1 FROM lines WHERE id = $1', [id]);
    if (!rows[0]) throw notFound('Linha');
    const impact = await lineImpact(db, id);
    res.json({ data: { ...impact, action: impact.total > 0 ? 'archive' : 'delete' } });
  });

  // Sem referências: exclusão física. Com referências: arquiva (some para o usuário, histórico preservado)
  r.delete('/lines/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const now = clock();
    const result = await withTransaction(db, async (c) => {
      const { rows } = await c.query<{ code: string; archived_at: Date | null }>(
        'SELECT code, archived_at FROM lines WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!rows[0]) throw notFound('Linha');
      if (rows[0].archived_at) throw new AppError(409, 'already_archived', 'A linha já está arquivada');
      const impact = await lineImpact(c, id);
      if (impact.total === 0) {
        await c.query('DELETE FROM lines WHERE id = $1', [id]);
        return { result: 'deleted' as const, code: rows[0].code, impact, owners: [] as string[] };
      }
      await c.query("UPDATE lines SET archived_at = $2, status = 'inactive', updated_at = now() WHERE id = $1", [id, now]);
      const { rows: owners } = await c.query<{ user_id: string }>(
        'UPDATE proximity_alerts SET active = false WHERE line_id = $1 AND active RETURNING user_id',
        [id],
      );
      return { result: 'archived' as const, code: rows[0].code, impact, owners: [...new Set(owners.map((o) => o.user_id))] };
    });
    // Donos de alertas de proximidade são avisados de que o alerta foi desligado
    for (const userId of result.owners) {
      await notify(db, deps.push, {
        userId,
        type: 'system',
        title: `Linha ${result.code} desativada`,
        body: `A linha ${result.code} foi desativada pela operação e seus alertas de chegada para ela foram desligados.`,
        lineId: id,
        data: { kind: 'line_archived' },
        dedupeKey: `archived:${id}`,
        at: now,
      });
    }
    await afterWrite();
    await adminAudit(deps, req, `line.${result.result}`, 'line', id, { code: result.code, impact: result.impact });
    res.json({ data: { result: result.result, impact: result.impact } });
  });

  // ---------- Paradas ----------
  r.get('/stops', async (req, res) => {
    const q = parse(z.object({ q: z.string().max(60).optional() }), req.query);
    const { rows } = await db.query<{
      id: number;
      code: string;
      name: string;
      lat: number;
      lng: number;
      zone_id: number | null;
      lines: number;
    }>(
      `SELECT s.id, s.code, s.name, s.lat, s.lng, s.zone_id,
              (SELECT count(DISTINCT ls.line_id)::int FROM line_stops ls JOIN lines l ON l.id = ls.line_id
                WHERE ls.stop_id = s.id AND l.archived_at IS NULL) AS lines
         FROM stops s`,
    );
    const term = q.q ? normalize(q.q) : '';
    const list = rows
      .filter((s) => !term || normalize(`${s.code} ${s.name}`).includes(term))
      .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }))
      .map((s) => ({ id: s.id, code: s.code, name: s.name, lat: s.lat, lng: s.lng, zoneId: s.zone_id, linesCount: s.lines }));
    res.json({ data: list, meta: { total: list.length } });
  });

  const saveStop = async (body: z.infer<typeof stopSchema>, id?: number) => {
    try {
      if (id == null) {
        const { rows } = await db.query<{ id: number }>(
          'INSERT INTO stops (code, name, lat, lng, zone_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
          [body.code, body.name, body.lat, body.lng, body.zoneId ?? null],
        );
        return rows[0]!.id;
      }
      const { rowCount } = await db.query('UPDATE stops SET code=$1, name=$2, lat=$3, lng=$4, zone_id=$5 WHERE id = $6', [
        body.code,
        body.name,
        body.lat,
        body.lng,
        body.zoneId ?? null,
        id,
      ]);
      if (!rowCount) throw notFound('Parada');
      return id;
    } catch (err) {
      const e = err as { code?: string; constraint?: string };
      if (e.code === '23505') throw new AppError(409, 'stop_code_taken', `Já existe uma parada com o código ${body.code}`);
      if (e.code === '23503') throw badRequest('Zona tarifária não encontrada');
      throw err;
    }
  };

  r.post('/stops', async (req, res) => {
    const body = parse(stopSchema, req.body);
    const id = await saveStop(body);
    await afterWrite();
    await adminAudit(deps, req, 'stop.created', 'stop', id, { code: body.code });
    res.status(201).json({ data: { id } });
  });

  r.put('/stops/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const body = parse(stopSchema, req.body);
    await saveStop(body, id);
    await afterWrite();
    await adminAudit(deps, req, 'stop.updated', 'stop', id, { code: body.code });
    res.json({ data: { id } });
  });

  r.delete('/stops/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM line_stops WHERE stop_id = $1', [id]);
    if (rows[0]!.n > 0)
      throw new AppError(409, 'stop_in_use', 'Esta parada é usada por alguma linha. Tire-a dos trajetos antes de excluir.');
    const { rowCount } = await db.query('DELETE FROM stops WHERE id = $1', [id]);
    if (!rowCount) throw notFound('Parada');
    await afterWrite();
    await adminAudit(deps, req, 'stop.deleted', 'stop', id);
    res.status(204).end();
  });

  return r;
}
