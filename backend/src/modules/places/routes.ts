import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { haversine } from '../../lib/geo.js';
import { parse } from '../../lib/http.js';

/** RF25 — lugares de interesse próximos (hospitais, shoppings, escolas…). */
export const POI_CATEGORIES = ['hospital', 'shopping', 'school', 'park', 'pharmacy', 'terminal', 'other'] as const;

export function placeRoutes(deps: Deps): Router {
  const r = Router();
  r.get('/pois', async (req, res) => {
    const q = parse(
      z.object({
        lat: z.coerce.number().min(-90).max(90),
        lng: z.coerce.number().min(-180).max(180),
        radius: z.coerce.number().int().min(100).max(10_000).default(1500),
        category: z.enum(POI_CATEGORIES).optional(),
      }),
      req.query,
    );
    // Caixa aproximada no SQL e distância exata em memória
    const dLat = q.radius / 111_000;
    const dLng = q.radius / (111_000 * Math.cos((q.lat * Math.PI) / 180));
    const params: unknown[] = [q.lat - dLat, q.lat + dLat, q.lng - dLng, q.lng + dLng];
    const cat = q.category ? `AND category = $${params.push(q.category)}` : '';
    const { rows } = await deps.db.query<{ id: number; name: string; category: string; lat: number; lng: number }>(
      `SELECT id, name, category, lat, lng FROM pois WHERE lat BETWEEN $1 AND $2 AND lng BETWEEN $3 AND $4 ${cat}`,
      params,
    );
    const list = rows
      .map((p) => ({ ...p, distanceM: Math.round(haversine([q.lat, q.lng], [p.lat, p.lng])) }))
      .filter((p) => p.distanceM <= q.radius)
      .sort((a, b) => a.distanceM - b.distanceM);
    res.json({ data: list });
  });
  return r;
}
