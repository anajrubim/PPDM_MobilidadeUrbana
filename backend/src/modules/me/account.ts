import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { audit, clientIp } from '../../lib/audit.js';
import { currentUser } from '../../lib/auth.js';
import { AppError, notFound } from '../../lib/errors.js';
import { haversine, type LatLng } from '../../lib/geo.js';
import { idParam, parse, personName } from '../../lib/http.js';
import type { NetworkCache } from '../transit/network.js';

// ---------- Preferências (A-02, US54; base de US39/40/41/43/44/47, RF48, RF62) ----------

export const THEMES = ['system', 'light', 'dark'] as const;
export const UNITS = ['km', 'mi'] as const;
export const MAP_PROVIDERS = ['auto', 'osm', 'esri', 'esri_sat', 'carto_light', 'carto_dark', 'google'] as const;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato HH:MM');

export const preferencesPatch = z
  .object({
    theme: z.enum(THEMES),
    units: z.enum(UNITS),
    fareZoneId: idParam.nullable(),
    mapProvider: z.enum(MAP_PROVIDERS),
    dataSaver: z.boolean(),
    autoBrightness: z.boolean(),
    tts: z.boolean(),
    dailySummaryTime: hhmm.nullable(),
  })
  .partial()
  .extend({
    /** Quando a alteração foi feita no aparelho (pode ter ficado na fila offline). Padrão: agora. */
    updatedAt: z.iso.datetime({ offset: true }).optional(),
  });

const FIELD_COLUMN = {
  theme: 'theme',
  units: 'units',
  fareZoneId: 'fare_zone_id',
  mapProvider: 'map_provider',
  dataSaver: 'data_saver',
  autoBrightness: 'auto_brightness',
  tts: 'tts',
  dailySummaryTime: 'daily_summary_time',
} as const;
type PrefField = keyof typeof FIELD_COLUMN;

interface PrefRow {
  theme: string;
  units: string;
  fare_zone_id: number | null;
  map_provider: string;
  data_saver: boolean;
  auto_brightness: boolean;
  tts: boolean;
  daily_summary_time: string | null;
  field_updated: Record<string, string>;
  updated_at: Date;
}

export const preferencesDto = (p: PrefRow) => ({
  theme: p.theme,
  units: p.units,
  fareZoneId: p.fare_zone_id,
  mapProvider: p.map_provider,
  dataSaver: p.data_saver,
  autoBrightness: p.auto_brightness,
  tts: p.tts,
  dailySummaryTime: p.daily_summary_time,
  updatedAt: p.updated_at.toISOString(),
});

export async function loadPreferences(db: Deps['db'], userId: string): Promise<PrefRow> {
  await db.query('INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
  const { rows } = await db.query<PrefRow>('SELECT * FROM user_preferences WHERE user_id = $1', [userId]);
  return rows[0]!;
}

/** Contato de emergência (RF61): nome + telefone e/ou e-mail. */
const contactSchema = z
  .object({
    name: personName,
    phone: z
      .string()
      .trim()
      .regex(/^\+?[\d\s()-]{8,20}$/, 'Telefone inválido')
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
    email: z
      .preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() || null : v), z.email('E-mail inválido').max(254).nullable())
      .optional()
      .transform((v) => v ?? null),
  })
  .refine((c) => c.phone || c.email, { message: 'Informe telefone ou e-mail', path: ['phone'] });

/** Ícones permitidos nas favoritas (RF47) — os mesmos nomes de `Icon.tsx` no app. */
export const FAVORITE_ICONS = [
  'bus',
  'star',
  'home',
  'work',
  'school',
  'heart',
  'cart',
  'hospital',
  'park',
  'moon',
  'bolt',
  'flag',
] as const;

/** Rotas da conta: preferências, sessões, tutorial, contato de emergência, favoritas personalizadas e lugares frequentes. */
export function accountRoutes(deps: Deps, cache: NetworkCache): Router {
  const { db, clock, logger } = deps;
  const r = Router();

  r.get('/preferences', async (req, res) => {
    res.json({ data: preferencesDto(await loadPreferences(db, currentUser(req).id)) });
  });

  r.patch('/preferences', async (req, res) => {
    const body = parse(preferencesPatch, req.body);
    const userId = currentUser(req).id;
    const current = await loadPreferences(db, userId);
    const at = body.updatedAt ? new Date(body.updatedAt) : clock();
    if (at.getTime() > clock().getTime() + 5 * 60_000) throw new AppError(422, 'validation_error', 'Data da alteração no futuro');
    if (body.fareZoneId != null) {
      const { rows } = await db.query('SELECT 1 FROM fare_zones WHERE id = $1', [body.fareZoneId]);
      if (!rows[0]) throw notFound('Zona tarifária');
    }
    const sets: string[] = [];
    const params: unknown[] = [userId];
    const stamps: Record<string, string> = { ...current.field_updated };
    // US54 — último a gravar vence, campo a campo: um aparelho que ficou offline não desfaz mudança mais nova
    for (const f of Object.keys(FIELD_COLUMN) as PrefField[]) {
      if (!(f in body) || body[f] === undefined) continue;
      const prev = stamps[f] ? Date.parse(stamps[f]) : 0;
      if (at.getTime() < prev) continue;
      sets.push(`${FIELD_COLUMN[f]} = $${params.push(body[f])}`);
      stamps[f] = at.toISOString();
    }
    if (sets.length) {
      sets.push(`field_updated = $${params.push(JSON.stringify(stamps))}`, 'updated_at = now()');
      await db.query(`UPDATE user_preferences SET ${sets.join(', ')} WHERE user_id = $1`, params);
    }
    res.json({ data: preferencesDto(await loadPreferences(db, userId)) });
  });

  // US56 — tutorial visto nesta conta
  r.post('/onboarded', async (req, res) => {
    await db.query('UPDATE users SET onboarded_at = COALESCE(onboarded_at, now()) WHERE id = $1', [currentUser(req).id]);
    res.status(204).end();
  });

  // ---------- Aparelhos conectados (A-03, US54) ----------
  r.get('/sessions', async (req, res) => {
    const u = currentUser(req);
    const { rows } = await db.query<{ id: string; device_label: string; created_at: Date; last_seen_at: Date }>(
      `SELECT id, device_label, created_at, last_seen_at FROM sessions
        WHERE user_id = $1 AND revoked_at IS NULL ORDER BY last_seen_at DESC LIMIT 50`,
      [u.id],
    );
    res.json({
      data: rows.map((s) => ({
        id: s.id,
        deviceLabel: s.device_label,
        createdAt: s.created_at.toISOString(),
        lastSeenAt: s.last_seen_at.toISOString(),
        current: s.id === u.sessionId,
      })),
    });
  });

  r.delete('/sessions/:id', async (req, res) => {
    const u = currentUser(req);
    const id = parse(z.uuid('Id inválido'), req.params.id);
    const { rowCount } = await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL', [
      id,
      u.id,
    ]);
    if (!rowCount) throw notFound('Sessão');
    void audit(db, { actorId: u.id, action: 'session.revoked', entity: 'session', entityId: id, ip: clientIp(req) }, logger);
    res.status(204).end();
  });

  r.post('/sessions/revoke-others', async (req, res) => {
    const u = currentUser(req);
    const { rowCount } = await db.query(
      'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND id IS DISTINCT FROM $2',
      [u.id, u.sessionId ?? null],
    );
    void audit(
      db,
      { actorId: u.id, action: 'session.revoked_others', entity: 'session', details: { count: rowCount }, ip: clientIp(req) },
      logger,
    );
    res.json({ data: { revoked: rowCount ?? 0 } });
  });

  // ---------- Contato de emergência (RF61) ----------
  r.get('/emergency-contact', async (req, res) => {
    const { rows } = await db.query<{ name: string; phone: string | null; email: string | null }>(
      'SELECT name, phone, email FROM emergency_contacts WHERE user_id = $1',
      [currentUser(req).id],
    );
    res.json({ data: rows[0] ?? null });
  });

  r.put('/emergency-contact', async (req, res) => {
    const c = parse(contactSchema, req.body);
    await db.query(
      `INSERT INTO emergency_contacts (user_id, name, phone, email) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name, phone = EXCLUDED.phone, email = EXCLUDED.email`,
      [currentUser(req).id, c.name, c.phone, c.email],
    );
    res.json({ data: c });
  });

  r.delete('/emergency-contact', async (req, res) => {
    await db.query('DELETE FROM emergency_contacts WHERE user_id = $1', [currentUser(req).id]);
    res.status(204).end();
  });

  // ---------- Ícone e cor das favoritas (RF47) ----------
  r.patch('/favorites/:lineId', async (req, res) => {
    const lineId = parse(idParam, req.params.lineId);
    const body = parse(
      z.object({
        icon: z.enum(FAVORITE_ICONS).nullable().optional(),
        color: z
          .string()
          .regex(/^#[0-9A-Fa-f]{6}$/, 'Cor inválida')
          .nullable()
          .optional(),
      }),
      req.body,
    );
    const { rows } = await db.query<{ icon: string | null; color: string | null }>(
      `UPDATE favorites SET icon = CASE WHEN $3::boolean THEN $4 ELSE icon END, color = CASE WHEN $5::boolean THEN $6 ELSE color END
        WHERE user_id = $1 AND line_id = $2 RETURNING icon, color`,
      [currentUser(req).id, lineId, 'icon' in body, body.icon ?? null, 'color' in body, body.color ?? null],
    );
    if (!rows[0]) throw notFound('Favorita');
    res.json({ data: { lineId, icon: rows[0].icon, color: rows[0].color } });
  });

  // ---------- Origens e destinos pelo histórico (RF65) ----------
  r.get('/places/suggestions', async (req, res) => {
    const userId = currentUser(req).id;
    const net = await cache.get();
    const { rows } = await db.query<{ origin_stop_id: number | null; dest_stop_id: number | null; created_at: Date }>(
      `SELECT origin_stop_id, dest_stop_id, created_at FROM trips WHERE user_id = $1 ORDER BY created_at DESC LIMIT 300`,
      [userId],
    );
    const nowHour = Number(
      new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(clock()),
    );
    const groups: { stopId: number; pos: LatLng; score: number; count: number; last: number }[] = [];
    const add = (stopId: number | null, at: Date, weight: number) => {
      if (stopId == null) return;
      const s = net.stops.get(stopId);
      if (!s) return;
      const pos: LatLng = [s.lat, s.lng];
      // Agrupa lugares a até 150 m (pontos vizinhos contam como o mesmo lugar)
      let g = groups.find((x) => haversine(x.pos, pos) <= 150);
      if (!g) groups.push((g = { stopId, pos, score: 0, count: 0, last: 0 }));
      const hour = Number(
        new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(at),
      );
      const diff = Math.min(Math.abs(hour - nowHour), 24 - Math.abs(hour - nowHour));
      // Viagens no mesmo horário do dia pesam mais
      g.score += weight * (diff <= 1 ? 2 : diff <= 3 ? 1.3 : 1);
      g.count++;
      g.last = Math.max(g.last, at.getTime());
    };
    for (const t of rows) {
      add(t.origin_stop_id, t.created_at, 1);
      add(t.dest_stop_id, t.created_at, 1.2);
    }
    const dto = (g: (typeof groups)[number]) => {
      const s = net.stops.get(g.stopId)!;
      return { stopId: s.id, name: s.name, lat: s.lat, lng: s.lng, count: g.count, lastUsedAt: new Date(g.last).toISOString() };
    };
    const recent = [...groups]
      .sort((a, b) => b.last - a.last)
      .slice(0, 5)
      .map(dto);
    const frequent = groups
      .filter((g) => g.count >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map(dto);
    res.json({ data: { recent, frequent } });
  });

  return r;
}
