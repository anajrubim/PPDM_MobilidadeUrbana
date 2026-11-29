import { Router } from 'express';
import type { Deps } from '../../app.js';
import type { Queryable } from '../../db/pool.js';
import type { Itinerary } from '../planner/planner.js';
import type { Network } from '../transit/network.js';

/**
 * US41 / ADR-011 — regra tarifária de demonstração:
 * - cada parada pertence a uma zona (A, B, C) com uma tarifa;
 * - a viagem paga a tarifa da MAIOR zona por onde embarca ou desembarca;
 * - baldeação em até 2 h da primeira partida não paga de novo (integração);
 * - viagem só a pé custa zero.
 */
export const TRANSFER_WINDOW_MIN = 120;

export interface FareZone {
  id: number;
  code: string;
  name: string;
  fareCents: number;
}

export async function listZones(db: Queryable): Promise<FareZone[]> {
  const { rows } = await db.query<{ id: number; code: string; name: string; fare_cents: number }>(
    'SELECT id, code, name, fare_cents FROM fare_zones ORDER BY fare_cents, code',
  );
  return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, fareCents: r.fare_cents }));
}

/** Tarifa de uma opção do planejador (centavos). `fallbackZoneId` = "minha zona" quando a parada não tem zona. */
export function itineraryCost(
  net: Network,
  zones: FareZone[],
  it: Pick<Itinerary, 'legs' | 'durationMin'>,
  fallbackZoneId?: number | null,
): number {
  const byId = new Map(zones.map((z) => [z.id, z]));
  const cheapest = zones[0]?.fareCents ?? 0;
  const fareOf = (stopId: number) => {
    const z = net.stops.get(stopId)?.zoneId ?? fallbackZoneId ?? null;
    return (z != null ? byId.get(z)?.fareCents : undefined) ?? cheapest;
  };
  const bus = it.legs.filter((l) => l.type === 'bus');
  if (!bus.length) return 0;
  // Viagens com mais de 2 h (raras na rede de demonstração) pagam uma tarifa por bloco de 2 h
  const blocks = Math.max(1, Math.ceil(it.durationMin / TRANSFER_WINDOW_MIN));
  const max = Math.max(...bus.flatMap((l) => [fareOf(l.from.id), fareOf(l.to.id)]));
  return max * blocks;
}

/** RF77 — constantes da estimativa de economia em relação ao carro (rotuladas como estimativa no app). */
export const CAR_COST_CENTS_PER_KM = 90;
export const CAR_SPEED_KMH = 25;
/** Tempo médio para estacionar no centro (min). */
export const CAR_PARKING_MIN = 10;
/** Estacionamento rotativo/particular médio por viagem (centavos). */
export const CAR_PARKING_CENTS = 600;

export function savingsVsCar(trips: { distanceM: number; durationMin: number; fareCents: number }[]) {
  let money = 0;
  let minutes = 0;
  for (const t of trips) {
    const km = t.distanceM / 1000;
    money += Math.round(km * CAR_COST_CENTS_PER_KM) + CAR_PARKING_CENTS - t.fareCents;
    minutes += (km / CAR_SPEED_KMH) * 60 + CAR_PARKING_MIN - t.durationMin;
  }
  return { moneyCents: Math.max(0, money), minutes: Math.max(0, Math.round(minutes)), trips: trips.length };
}

/** GET /fares — zonas e tarifas (público). */
export function fareRoutes(deps: Deps): Router {
  const r = Router();
  r.get('/fares', async (_req, res) => {
    res.json({ data: { zones: await listZones(deps.db), transferWindowMin: TRANSFER_WINDOW_MIN } });
  });
  return r;
}
