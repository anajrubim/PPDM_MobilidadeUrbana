import { distanceM, type LatLng } from './geo';

/**
 * F-01 — Viagem ativa (US50, US51, US53, RF81). Lógica pura, sem React: recebe o plano escolhido, cada leitura de GPS
 * e os veículos simulados por perto, e devolve o novo estado e os eventos a avisar.
 */

// ---------- Constantes (documentadas no ADR-010) ----------
/** Fora do trajeto: mais longe que isso da linha do trajeto… */
export const OFF_ROUTE_M = 120;
/** …em pelo menos N leituras seguidas… */
export const OFF_ROUTE_READINGS = 3;
/** …por pelo menos 30 s (evita alarme por um salto do GPS). */
export const OFF_ROUTE_MIN_MS = 30_000;
/** Embarque: velocidade acima disso indica que está dentro de um veículo. */
export const BOARD_SPEED_KMH = 8;
/** Perto do trajeto da linha esperada. */
export const ON_SHAPE_M = 60;
/** Veículo simulado da linha esperada a menos disso confirma o embarque. */
export const VEHICLE_NEAR_M = 150;
/** "Prepare-se para descer": a 1 parada ou a até 400 m do fim da perna de ônibus. */
export const GET_OFF_SOON_M = 400;
/** Chegou (fim de perna ou destino). */
export const ARRIVED_M = 50;
/** Saltos maiores que isso entre leituras não contam na distância percorrida (erro do GPS). */
export const MAX_JUMP_M = 1_000;
/** Recálculo automático: no máximo 1 por minuto (F-04). */
export const RECALC_MIN_INTERVAL_MS = 60_000;

export interface TripStop {
  id: number;
  name: string;
  lat: number;
  lng: number;
}
export type TripLeg =
  | { type: 'walk'; from: { name: string; lat: number; lng: number }; to: { name: string; lat: number; lng: number }; distanceM?: number }
  | {
      type: 'bus';
      line: { id: number; code: string; color?: string };
      from: TripStop;
      to: TripStop;
      path: [number, number][];
      stops?: TripStop[];
    };

export interface TripPlan {
  legs: TripLeg[];
  destination: { name: string; lat: number; lng: number };
}

export interface Reading {
  lat: number;
  lng: number;
  /** ms */
  t: number;
  /** km/h, quando o GPS informa */
  speedKmh?: number | null;
}

export interface NearbyVehicle {
  lineId: number;
  lat: number;
  lng: number;
}
export interface OtherShape {
  lineId: number;
  lineCode: string;
  path: [number, number][];
}

export type TripStatus = 'walking_to_stop' | 'waiting' | 'on_board' | 'transfer' | 'arriving' | 'arrived' | 'off_route';
export type BoardingCheck = 'validated' | 'unconfirmed' | 'wrong_bus';

export interface TripState {
  status: TripStatus;
  legIndex: number;
  boarding: BoardingCheck | null;
  /** Linha que parece ser a real quando `wrong_bus`. */
  wrongLineCode: string | null;
  offRouteCount: number;
  offRouteSince: number | null;
  /** Estado antes de sair do trajeto (para voltar quando retornar). */
  beforeOffRoute: TripStatus | null;
  last: Reading | null;
  distanceM: number;
  /** Pernas que já tiveram o aviso de descer (uma vez por perna). */
  warnedLegs: number[];
  startedAt: number | null;
}

export type TripEvent =
  | { type: 'boarded'; legIndex: number; lineCode: string; check: BoardingCheck }
  | { type: 'wrong_bus'; legIndex: number; expected: string; actual: string | null }
  | { type: 'get_off_soon'; legIndex: number; stopName: string }
  | { type: 'leg_done'; legIndex: number }
  | { type: 'off_route' }
  | { type: 'back_on_route' }
  | { type: 'arrived' };

const ll = (p: { lat: number; lng: number }): LatLng => ({ latitude: p.lat, longitude: p.lng });
const pair = (p: [number, number]): LatLng => ({ latitude: p[0], longitude: p[1] });

/** Distância (m) de um ponto a um segmento, em projeção local (precisa o bastante para algumas centenas de metros). */
export function distanceToSegmentM(p: LatLng, a: LatLng, b: LatLng): number {
  const k = Math.cos((p.latitude * Math.PI) / 180);
  const toXY = (q: LatLng) => ({ x: q.longitude * k * 111_320, y: q.latitude * 110_540 });
  const P = toXY(p);
  const A = toXY(a);
  const B = toXY(b);
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2));
  return Math.hypot(P.x - (A.x + t * dx), P.y - (A.y + t * dy));
}

/** Distância (m) de um ponto à polilinha. Polilinha vazia = infinito; um ponto só = distância até ele. */
export function distanceToPathM(p: LatLng, path: LatLng[]): number {
  if (path.length === 0) return Infinity;
  if (path.length === 1) return distanceM(p, path[0]!);
  let best = Infinity;
  for (let i = 1; i < path.length; i++) best = Math.min(best, distanceToSegmentM(p, path[i - 1]!, path[i]!));
  return best;
}

/** Trajeto esperado de uma perna (a pé: linha reta da origem ao destino da perna). */
export function legPath(leg: TripLeg): LatLng[] {
  if (leg.type === 'walk') return [ll(leg.from), ll(leg.to)];
  return leg.path.length >= 2 ? leg.path.map(pair) : [ll(leg.from), ll(leg.to)];
}

export function initialState(plan: TripPlan): TripState {
  const first = plan.legs[0];
  return {
    status: !first ? 'arriving' : first.type === 'walk' ? (plan.legs.length === 1 ? 'arriving' : 'walking_to_stop') : 'waiting',
    legIndex: 0,
    boarding: null,
    wrongLineCode: null,
    offRouteCount: 0,
    offRouteSince: null,
    beforeOffRoute: null,
    last: null,
    distanceM: 0,
    warnedLegs: [],
    startedAt: null,
  };
}

/** Velocidade (km/h): a do GPS ou a calculada entre leituras. */
export function speedOf(prev: Reading | null, cur: Reading): number {
  if (cur.speedKmh != null && cur.speedKmh >= 0) return cur.speedKmh;
  if (!prev || cur.t <= prev.t) return 0;
  return (distanceM(ll(prev), ll(cur)) / ((cur.t - prev.t) / 1000)) * 3.6;
}

/** Quantas paradas faltam até o fim da perna (pela parada mais próxima da posição). */
export function stopsLeft(leg: Extract<TripLeg, { type: 'bus' }>, p: LatLng): number | null {
  const stops = leg.stops;
  if (!stops || stops.length < 2) return null;
  let nearest = 0;
  let best = Infinity;
  stops.forEach((s, i) => {
    const d = distanceM(p, ll(s));
    if (d < best) {
      best = d;
      nearest = i;
    }
  });
  const end = stops.findIndex((s) => s.id === leg.to.id);
  return (end >= 0 ? end : stops.length - 1) - nearest;
}

/** Status depois de terminar a perna `i`. */
function statusAfterLeg(plan: TripPlan, i: number): TripStatus {
  const next = plan.legs[i + 1];
  if (!next) return 'arriving';
  if (next.type === 'bus') return plan.legs[i]?.type === 'bus' ? 'transfer' : 'waiting';
  return i + 1 === plan.legs.length - 1 ? 'arriving' : 'walking_to_stop';
}

/** Processa uma leitura de GPS. Pura: não altera o estado recebido. */
export function step(
  plan: TripPlan,
  prev: TripState,
  r: Reading,
  ctx: { vehicles?: NearbyVehicle[]; otherShapes?: OtherShape[] } = {},
): { state: TripState; events: TripEvent[] } {
  const events: TripEvent[] = [];
  if (prev.status === 'arrived') return { state: prev, events };
  const s: TripState = { ...prev, warnedLegs: [...prev.warnedLegs], startedAt: prev.startedAt ?? r.t };
  const here = ll(r);

  // Distância real percorrida (RF81), ignorando saltos do GPS
  if (prev.last) {
    const d = distanceM(ll(prev.last), here);
    if (d <= MAX_JUMP_M) s.distanceM = prev.distanceM + d;
  }
  const speed = speedOf(prev.last, r);
  s.last = r;

  // Destino final
  if (distanceM(here, ll(plan.destination)) <= ARRIVED_M) {
    s.status = 'arrived';
    s.offRouteCount = 0;
    s.offRouteSince = null;
    events.push({ type: 'arrived' });
    return { state: s, events };
  }

  const leg = plan.legs[s.legIndex];
  if (!leg) return { state: s, events };

  // Fora do trajeto (US53): longe da perna atual em N leituras seguidas por pelo menos 30 s
  const off = distanceToPathM(here, legPath(leg)) > OFF_ROUTE_M;
  if (off) {
    s.offRouteCount = prev.offRouteCount + 1;
    s.offRouteSince = prev.offRouteSince ?? r.t;
    if (s.status !== 'off_route' && s.offRouteCount >= OFF_ROUTE_READINGS && r.t - s.offRouteSince >= OFF_ROUTE_MIN_MS) {
      s.beforeOffRoute = s.status;
      s.status = 'off_route';
      events.push({ type: 'off_route' });
    }
  } else {
    s.offRouteCount = 0;
    s.offRouteSince = null;
    if (s.status === 'off_route') {
      s.status = s.beforeOffRoute ?? 'walking_to_stop';
      s.beforeOffRoute = null;
      events.push({ type: 'back_on_route' });
    }
  }
  if (s.status === 'off_route') return { state: s, events };

  if (leg.type === 'walk') {
    // Chegou ao fim da perna a pé (o ponto de embarque da próxima)
    if (distanceM(here, ll(leg.to)) <= ARRIVED_M && s.legIndex < plan.legs.length - 1) {
      events.push({ type: 'leg_done', legIndex: s.legIndex });
      s.status = statusAfterLeg(plan, s.legIndex);
      s.legIndex += 1;
      s.boarding = null;
    }
    return { state: s, events };
  }

  // Perna de ônibus
  const onExpected = distanceToPathM(here, legPath(leg)) < ON_SHAPE_M;
  if (s.status === 'waiting' || s.status === 'transfer') {
    if (speed > BOARD_SPEED_KMH) {
      s.status = 'on_board';
      s.boarding = 'unconfirmed';
      events.push({ type: 'boarded', legIndex: s.legIndex, lineCode: leg.line.code, check: 'unconfirmed' });
    }
  }
  if (s.status === 'on_board' || s.status === 'arriving') {
    if (speed > BOARD_SPEED_KMH) {
      const vehicleNear = (ctx.vehicles ?? []).some((v) => v.lineId === leg.line.id && distanceM(here, ll(v)) < VEHICLE_NEAR_M);
      const other = (ctx.otherShapes ?? []).find((o) => o.lineId !== leg.line.id && distanceToPathM(here, o.path.map(pair)) < ON_SHAPE_M);
      let check: BoardingCheck = s.boarding ?? 'unconfirmed';
      if (onExpected && vehicleNear) check = 'validated';
      else if (other && distanceToPathM(here, legPath(leg)) > OFF_ROUTE_M) check = 'wrong_bus';
      else if (check !== 'validated') check = 'unconfirmed';
      if (check !== s.boarding) {
        if (check === 'wrong_bus') {
          s.wrongLineCode = other?.lineCode ?? null;
          events.push({ type: 'wrong_bus', legIndex: s.legIndex, expected: leg.line.code, actual: s.wrongLineCode });
        } else if (check === 'validated') events.push({ type: 'boarded', legIndex: s.legIndex, lineCode: leg.line.code, check });
        s.boarding = check;
      }
    }
    // Prepare-se para descer (US51): uma vez por perna
    const left = stopsLeft(leg, here);
    const nearEnd = distanceM(here, ll(leg.to)) <= GET_OFF_SOON_M || (left !== null && left <= 1);
    if (nearEnd && !s.warnedLegs.includes(s.legIndex)) {
      s.warnedLegs.push(s.legIndex);
      s.status = 'arriving';
      events.push({ type: 'get_off_soon', legIndex: s.legIndex, stopName: leg.to.name });
    }
    // Desceu no ponto
    if (distanceM(here, ll(leg.to)) <= ARRIVED_M && s.legIndex < plan.legs.length - 1) {
      events.push({ type: 'leg_done', legIndex: s.legIndex });
      s.status = statusAfterLeg(plan, s.legIndex);
      s.legIndex += 1;
      s.boarding = null;
      s.wrongLineCode = null;
    }
  }
  return { state: s, events };
}

/** F-04 — pode recalcular agora? (máx. 1 por minuto) */
export function canRecalculate(lastAt: number | null, now: number): boolean {
  return lastAt === null || now - lastAt >= RECALC_MIN_INTERVAL_MS;
}

/** Texto da faixa de status (F-02). */
export function statusText(plan: TripPlan, s: TripState): string {
  const leg = plan.legs[s.legIndex];
  switch (s.status) {
    case 'walking_to_stop':
      return leg ? `Caminhe até ${leg.to.name}` : 'Caminhando';
    case 'waiting':
      return leg?.type === 'bus' ? `Aguarde a linha ${leg.line.code} em ${leg.from.name}` : 'Aguardando';
    case 'transfer':
      return leg?.type === 'bus' ? `Baldeação: pegue a linha ${leg.line.code} em ${leg.from.name}` : 'Baldeação';
    case 'on_board':
      if (leg?.type !== 'bus') return 'Em viagem';
      if (s.boarding === 'validated') return `Você está no ônibus certo (${leg.line.code})`;
      if (s.boarding === 'wrong_bus') return `Parece que este não é o ônibus ${leg.line.code}`;
      return 'Aguardando confirmação do embarque';
    case 'arriving':
      return leg?.type === 'bus' ? `Prepare-se para descer em ${leg.to.name}` : `Quase lá: ${plan.destination.name}`;
    case 'arrived':
      return `Você chegou: ${plan.destination.name}`;
    case 'off_route':
      return 'Você saiu do trajeto';
  }
}

/** Converte uma opção do planejador num plano de viagem ativa. */
export function planFromOption(
  legs: (
    | { type: 'walk'; from: { name: string; lat: number; lng: number }; to: { name: string; lat: number; lng: number }; distanceM: number }
    | { type: 'bus'; line: { id: number; code: string; color: string }; from: TripStop; to: TripStop; path: [number, number][] }
  )[],
  destination: { name: string; lat: number; lng: number },
): TripPlan {
  return { legs: legs.map((l) => ({ ...l })) as TripLeg[], destination };
}

/**
 * Modo demonstração (F-02): posições ao longo do trajeto, a pé a ~5 km/h e de ônibus a ~25 km/h, uma a cada `everyS`.
 * Usado no navegador, no E2E e no vídeo — nada vai para a API como posição real.
 */
export function simulateReadings(plan: TripPlan, startT: number, everyS = 5): Reading[] {
  const out: Reading[] = [];
  let t = startT;
  for (const leg of plan.legs) {
    const pts = legPath(leg);
    const kmh = leg.type === 'bus' ? 25 : 5;
    const stepM = (kmh / 3.6) * everyS;
    if (leg.type === 'bus') {
      // Espera no ponto: duas leituras paradas
      const p0 = pts[0]!;
      out.push({ lat: p0.latitude, lng: p0.longitude, t: (t += everyS * 1000), speedKmh: 0 });
      out.push({ lat: p0.latitude, lng: p0.longitude, t: (t += everyS * 1000), speedKmh: 0 });
    }
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const d = distanceM(a, b);
      const n = Math.max(1, Math.ceil(d / stepM));
      for (let k = 1; k <= n; k++) {
        const f = k / n;
        out.push({
          lat: a.latitude + (b.latitude - a.latitude) * f,
          lng: a.longitude + (b.longitude - a.longitude) * f,
          t: (t += everyS * 1000),
          speedKmh: kmh,
        });
      }
    }
  }
  const d = plan.destination;
  out.push({ lat: d.lat, lng: d.lng, t: t + everyS * 1000, speedKmh: 0 });
  return out;
}
