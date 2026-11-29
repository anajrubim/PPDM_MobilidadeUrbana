import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { withTransaction } from '../../db/pool.js';
import { AppError, notFound } from '../../lib/errors.js';
import { dbId, idParam, parse } from '../../lib/http.js';
import { cleanText } from '../community/text.js';
import { insertServiceAlert, type ServiceAlerts } from '../realtime/service-alerts.js';
import type { NetworkCache } from '../transit/network.js';
import { adminAudit } from './common.js';

const text = (max: number, what: string) =>
  cleanText(max)
    .refine((v): v is string => !!v, `Informe ${what}`)
    .pipe(z.string().regex(/^[^<>]*$/, 'Sem HTML, por favor'));

/** US38 — manutenções (service_alerts kind='maintenance') e US37 — comunicados em massa. */
export function adminOperationRoutes(deps: Deps, cache: NetworkCache, alerts: ServiceAlerts): Router {
  const { db, clock, push, config } = deps;
  const r = Router();

  // ---------- Manutenções (US38) ----------
  const maintenanceSchema = z
    .object({
      lineId: dbId,
      title: text(120, 'o título'),
      message: text(600, 'a mensagem'),
      startsAt: z.iso.datetime({ offset: true }),
      endsAt: z.iso.datetime({ offset: true }),
    })
    .refine((m) => Date.parse(m.endsAt) > Date.parse(m.startsAt), { message: 'O fim precisa ser depois do início', path: ['endsAt'] });

  interface MRow {
    id: number;
    line_id: number;
    title: string;
    message: string;
    starts_at: Date;
    ends_at: Date;
    created_at: Date;
    created_by: string | null;
    author: string | null;
  }
  const mDto = async (m: MRow) => {
    const line = (await cache.get()).lineById.get(m.line_id);
    const now = clock();
    return {
      id: m.id,
      line: line
        ? { id: line.id, code: line.code, name: line.name, color: line.color }
        : { id: m.line_id, code: '?', name: '', color: '#888888' },
      title: m.title,
      message: m.message,
      startsAt: m.starts_at.toISOString(),
      endsAt: m.ends_at.toISOString(),
      state: now < m.starts_at ? 'upcoming' : now < m.ends_at ? 'active' : 'ended',
      author: m.author,
      createdAt: m.created_at.toISOString(),
    };
  };
  const overlaps = async (lineId: number, s: string, e: string, except?: number) => {
    const { rows } = await db.query<{ id: number }>(
      `SELECT id FROM service_alerts WHERE kind = 'maintenance' AND line_id = $1 AND starts_at < $3 AND ends_at > $2 AND id IS DISTINCT FROM $4`,
      [lineId, s, e, except ?? null],
    );
    return rows.map((x) => x.id);
  };

  r.get('/maintenance', async (req, res) => {
    const q = parse(z.object({ state: z.enum(['upcoming', 'active', 'ended', 'all']).default('all') }), req.query);
    const { rows } = await db.query<MRow>(
      `SELECT a.*, u.name AS author FROM service_alerts a LEFT JOIN users u ON u.id = a.created_by
        WHERE a.kind = 'maintenance' ORDER BY a.starts_at DESC LIMIT 300`,
    );
    const list = await Promise.all(rows.map(mDto));
    res.json({ data: q.state === 'all' ? list : list.filter((m) => m.state === q.state) });
  });

  r.post('/maintenance', async (req, res) => {
    const b = parse(maintenanceSchema, req.body);
    if (!(await cache.get()).lineById.has(b.lineId)) throw notFound('Linha');
    const conflicts = await overlaps(b.lineId, b.startsAt, b.endsAt);
    const a = await insertServiceAlert(db, {
      lineId: b.lineId,
      kind: 'maintenance',
      title: b.title,
      message: b.message,
      startsAt: new Date(b.startsAt),
      endsAt: new Date(b.endsAt),
      createdBy: req.user!.id,
    });
    alerts.invalidate();
    await adminAudit(deps, req, 'maintenance.created', 'service_alert', a.id, { lineId: b.lineId, startsAt: b.startsAt, endsAt: b.endsAt });
    res
      .status(201)
      .json({ data: { id: a.id, warnings: conflicts.length ? [`Sobrepõe outra manutenção desta linha (${conflicts.join(', ')})`] : [] } });
  });

  r.put('/maintenance/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const b = parse(maintenanceSchema, req.body);
    const conflicts = await overlaps(b.lineId, b.startsAt, b.endsAt, id);
    const { rowCount } = await db.query(
      `UPDATE service_alerts SET line_id = $2, title = $3, message = $4, starts_at = $5, ends_at = $6 WHERE id = $1 AND kind = 'maintenance'`,
      [id, b.lineId, b.title, b.message, b.startsAt, b.endsAt],
    );
    if (!rowCount) throw notFound('Manutenção');
    alerts.invalidate();
    await adminAudit(deps, req, 'maintenance.updated', 'service_alert', id, { lineId: b.lineId, startsAt: b.startsAt, endsAt: b.endsAt });
    res.json({ data: { id, warnings: conflicts.length ? [`Sobrepõe outra manutenção desta linha (${conflicts.join(', ')})`] : [] } });
  });

  r.delete('/maintenance/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { rowCount } = await db.query(`DELETE FROM service_alerts WHERE id = $1 AND kind = 'maintenance'`, [id]);
    if (!rowCount) throw notFound('Manutenção');
    alerts.invalidate();
    await adminAudit(deps, req, 'maintenance.deleted', 'service_alert', id);
    res.status(204).end();
  });

  // ---------- Comunicados (US37) ----------
  const audienceSchema = z
    .object({ audience: z.enum(['all', 'line_favorites']), lineId: dbId.nullable().optional() })
    .refine((a) => a.audience === 'all' || a.lineId != null, { message: 'Escolha a linha', path: ['lineId'] });

  const recipientsSql = (audience: 'all' | 'line_favorites') =>
    audience === 'all'
      ? `SELECT id AS user_id FROM users WHERE role = 'user'`
      : `SELECT f.user_id FROM favorites f JOIN users u ON u.id = f.user_id WHERE f.line_id = $1 AND u.notify_service_alerts`;

  r.post('/announcements/preview', async (req, res) => {
    const a = parse(audienceSchema, req.body);
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM (${recipientsSql(a.audience)}) x`,
      a.audience === 'all' ? [] : [a.lineId],
    );
    res.json({ data: { recipients: rows[0]!.n } });
  });

  // 10 comunicados por hora por administrador (evita disparos acidentais em sequência)
  const announceLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => config.NODE_ENV === 'test',
    keyGenerator: (req) => `ann:${req.user!.id}`,
    handler: (_req, res) => res.status(429).json({ error: { code: 'rate_limited', message: 'Limite de 10 comunicados por hora.' } }),
  });

  r.post('/announcements', announceLimiter, async (req, res) => {
    const b = parse(z.object({ title: text(120, 'o título'), message: text(600, 'a mensagem') }).and(audienceSchema), req.body);
    if (b.audience === 'line_favorites' && !(await cache.get()).lineById.has(b.lineId!)) throw notFound('Linha');
    const now = clock();
    const { id, recipients } = await withTransaction(db, async (c) => {
      const { rows } = await c.query<{ id: number }>(
        `INSERT INTO announcements (author_id, title, message, audience, line_id, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [req.user!.id, b.title, b.message, b.audience, b.audience === 'all' ? null : b.lineId, now],
      );
      const annId = rows[0]!.id;
      // Uma instrução só (sem laço): funciona com milhares de destinatários
      const params: unknown[] = b.audience === 'all' ? [] : [b.lineId];
      const p = (v: unknown) => `$${params.push(v)}`;
      const ins = await c.query(
        `INSERT INTO notifications (user_id, type, title, body, line_id, data, dedupe_key, created_at)
         SELECT DISTINCT x.user_id, 'system', ${p(b.title)}, ${p(b.message)}, ${p(b.audience === 'all' ? null : b.lineId)}::int,
                ${p(JSON.stringify({ kind: 'announcement', announcementId: annId }))}::jsonb, ${p(`ann:${annId}`)}, ${p(now)}::timestamptz
           FROM (${recipientsSql(b.audience)}) x
         ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
        params,
      );
      await c.query('UPDATE announcements SET recipients = $2 WHERE id = $1', [annId, ins.rowCount ?? 0]);
      return { id: annId, recipients: ins.rowCount ?? 0 };
    });
    // Push (quando há provedor): em lotes, sem segurar a resposta
    if (push.enabled) {
      void (async () => {
        const { rows } = await db.query<{ token: string }>(
          `SELECT d.token FROM push_devices d JOIN notifications n ON n.user_id = d.user_id WHERE n.dedupe_key = $1`,
          [`ann:${id}`],
        );
        for (let i = 0; i < rows.length; i += 100) {
          await push.send(
            rows.slice(i, i + 100).map((x) => x.token),
            { title: b.title, body: b.message, data: { type: 'system', announcementId: id } },
          );
        }
      })().catch((err: unknown) => deps.logger.error({ err }, 'falha no push do comunicado'));
    }
    await adminAudit(deps, req, 'announcement.sent', 'announcement', id, { audience: b.audience, lineId: b.lineId ?? null, recipients });
    res.status(201).json({ data: { id, recipients } });
  });

  r.get('/announcements', async (_req, res) => {
    const { rows } = await db.query<{
      id: number;
      title: string;
      message: string;
      audience: string;
      line_id: number | null;
      recipients: number;
      created_at: Date;
      author: string | null;
    }>(`SELECT a.*, u.name AS author FROM announcements a LEFT JOIN users u ON u.id = a.author_id ORDER BY a.created_at DESC LIMIT 100`);
    const net = await cache.get();
    res.json({
      data: rows.map((a) => {
        const line = a.line_id ? net.lineById.get(a.line_id) : undefined;
        return {
          id: a.id,
          title: a.title,
          message: a.message,
          audience: a.audience,
          line: line ? { id: line.id, code: line.code, name: line.name } : null,
          recipients: a.recipients,
          author: a.author,
          createdAt: a.created_at.toISOString(),
        };
      }),
    });
  });

  // ---------- Zonas tarifárias (US41) ----------
  r.get('/fares', async (_req, res) => {
    const { rows } = await db.query<{ id: number; code: string; name: string; fare_cents: number; stops: number }>(
      'SELECT z.*, (SELECT count(*)::int FROM stops s WHERE s.zone_id = z.id) AS stops FROM fare_zones z ORDER BY z.fare_cents, z.code',
    );
    res.json({ data: rows.map((z) => ({ id: z.id, code: z.code, name: z.name, fareCents: z.fare_cents, stopsCount: z.stops })) });
  });

  const zoneSchema = z.object({
    code: z
      .string()
      .trim()
      .min(1)
      .max(10)
      .regex(/^[\p{L}\p{N}-]+$/u, 'Código inválido'),
    name: z.string().trim().min(2, 'Informe o nome').max(60),
    fareCents: z.number().int().min(1, 'Tarifa precisa ser maior que zero').max(100_000),
  });

  r.post('/fares', async (req, res) => {
    const b = parse(zoneSchema, req.body);
    const { rows } = await db
      .query<{ id: number }>('INSERT INTO fare_zones (code, name, fare_cents) VALUES ($1, $2, $3) RETURNING id', [
        b.code,
        b.name,
        b.fareCents,
      ])
      .catch((err: { code?: string }) => {
        if (err.code === '23505') throw new AppError(409, 'zone_code_taken', 'Já existe uma zona com esse código');
        throw err;
      });
    await adminAudit(deps, req, 'fare_zone.created', 'fare_zone', rows[0]!.id, b);
    res.status(201).json({ data: { id: rows[0]!.id } });
  });

  r.put('/fares/:id', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const b = parse(zoneSchema, req.body);
    const { rowCount } = await db
      .query('UPDATE fare_zones SET code = $2, name = $3, fare_cents = $4 WHERE id = $1', [id, b.code, b.name, b.fareCents])
      .catch((err: { code?: string }) => {
        if (err.code === '23505') throw new AppError(409, 'zone_code_taken', 'Já existe uma zona com esse código');
        throw err;
      });
    if (!rowCount) throw notFound('Zona');
    await adminAudit(deps, req, 'fare_zone.updated', 'fare_zone', id, b);
    res.json({ data: { id } });
  });

  return r;
}
