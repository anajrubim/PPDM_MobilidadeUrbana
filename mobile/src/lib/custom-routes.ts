import type { TripLeg, TripPlan } from './active-trip';
import type { CustomRoute, CustomRouteStop, LineDetail } from './types';

/** F-06 — limites (iguais aos da API). */
export const MIN_ROUTE_STOPS = 2;
export const MAX_ROUTE_STOPS = 15;
export const MAX_ROUTES = 20;

/** Move a parada `i` uma posição para cima (-1) ou para baixo (+1). */
export function moveStop<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/** Erro de validação da rota em edição (ou null). */
export function routeError(name: string, stops: { id: number }[]): string | null {
  if (!name.trim()) return 'Dê um nome à rota';
  if (stops.length < MIN_ROUTE_STOPS) return `Escolha ao menos ${MIN_ROUTE_STOPS} paradas`;
  if (stops.length > MAX_ROUTE_STOPS) return `No máximo ${MAX_ROUTE_STOPS} paradas`;
  if (stops.some((s, i) => i > 0 && stops[i - 1]!.id === s.id)) return 'A mesma parada não pode se repetir em seguida';
  return null;
}

/**
 * Plano da viagem ativa a partir da rota personalizada: trecho de ônibus segue as paradas da linha entre os dois pontos;
 * trecho a pé é uma reta.
 */
export function planFromRoute(route: CustomRoute, lines: Map<number, LineDetail>): TripPlan {
  const byId = new Map<number, CustomRouteStop>(route.stops.map((s) => [s.id, s]));
  const legs: TripLeg[] = [];
  for (const seg of route.segments ?? []) {
    const a = byId.get(seg.fromStopId);
    const b = byId.get(seg.toStopId);
    if (!a || !b) continue;
    if (seg.type === 'walk') {
      legs.push({ type: 'walk', from: a, to: b, distanceM: seg.distanceM });
      continue;
    }
    const line = lines.get(seg.line.id);
    const i = line?.stops.findIndex((s) => s.id === a.id) ?? -1;
    const j = line?.stops.findIndex((s) => s.id === b.id) ?? -1;
    const between = line && i >= 0 && j > i ? line.stops.slice(i, j + 1) : [a, b];
    legs.push({
      type: 'bus',
      line: { id: seg.line.id, code: seg.line.code, color: seg.line.color },
      from: a,
      to: b,
      path: between.map((s) => [s.lat, s.lng] as [number, number]),
      stops: between.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng })),
    });
  }
  const last = route.stops.at(-1)!;
  return { legs, destination: { name: last.name, lat: last.lat, lng: last.lng } };
}
