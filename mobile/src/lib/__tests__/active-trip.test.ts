import { distanceM, type LatLng } from '../geo';
import {
  ARRIVED_M,
  canRecalculate,
  distanceToPathM,
  distanceToSegmentM,
  initialState,
  legPath,
  MAX_JUMP_M,
  OFF_ROUTE_MIN_MS,
  OFF_ROUTE_READINGS,
  planFromOption,
  RECALC_MIN_INTERVAL_MS,
  simulateReadings,
  speedOf,
  statusText,
  step,
  stopsLeft,
  type NearbyVehicle,
  type OtherShape,
  type Reading,
  type TripEvent,
  type TripLeg,
  type TripPlan,
  type TripState,
} from '../active-trip';

/** Trajeto de teste em linha reta (norte), longitude fixa: 0,001° de latitude ≈ 110 m. */
const LNG = -46.63;
const at = (lat: number, lng = LNG): LatLng => ({ latitude: lat, longitude: lng });
const rd = (lat: number, t: number, speedKmh: number | null = null, lng = LNG): Reading => ({ lat, lng, t, speedKmh });

const STOPS = [-23.549, -23.547, -23.545, -23.543, -23.541].map((lat, i) => ({ id: i + 1, name: `Parada ${i + 1}`, lat, lng: LNG }));
const ORIGIN = { name: 'Casa', lat: -23.55, lng: LNG };
const DEST = { name: 'Trabalho', lat: -23.54, lng: LNG };

const walk1: TripLeg = { type: 'walk', from: ORIGIN, to: STOPS[0]!, distanceM: 111 };
const bus: Extract<TripLeg, { type: 'bus' }> = {
  type: 'bus',
  line: { id: 10, code: '101', color: '#123456' },
  from: STOPS[0]!,
  to: STOPS[4]!,
  path: STOPS.map((s) => [s.lat, s.lng] as [number, number]),
  stops: STOPS,
};
const walk2: TripLeg = { type: 'walk', from: STOPS[4]!, to: DEST, distanceM: 111 };
const plan: TripPlan = { legs: [walk1, bus, walk2], destination: DEST };

/** Estado já na perna de ônibus, aguardando no ponto. */
const waitingOnBus = (): TripState => ({ ...initialState(plan), status: 'waiting', legIndex: 1 });

/** Aplica várias leituras e junta os eventos. */
function run(p: TripPlan, s: TripState, readings: Reading[], ctx?: { vehicles?: NearbyVehicle[]; otherShapes?: OtherShape[] }) {
  const events: TripEvent[] = [];
  let state = s;
  for (const r of readings) {
    const out = step(p, state, r, ctx);
    state = out.state;
    events.push(...out.events);
  }
  return { state, events };
}

describe('F-01 — geometria do trajeto', () => {
  it('ponto sobre o segmento está a ~0 m', () => {
    expect(distanceToSegmentM(at(-23.545), at(-23.549), at(-23.541))).toBeLessThan(0.5);
  });
  it('distância perpendicular ao segmento', () => {
    // 0,001° de longitude no equador ≈ 111,32 m
    const d = distanceToSegmentM({ latitude: 0.0005, longitude: 0.001 }, { latitude: 0, longitude: 0 }, { latitude: 0.001, longitude: 0 });
    expect(d).toBeCloseTo(111.32, 0);
  });
  it('além da ponta do segmento, mede até a ponta', () => {
    const d = distanceToSegmentM(at(-23.539), at(-23.549), at(-23.541));
    expect(d).toBeCloseTo(221, -1);
  });
  it('segmento degenerado (a = b) mede até o ponto', () => {
    const d = distanceToSegmentM(at(-23.548), at(-23.549), at(-23.549));
    expect(d).toBeCloseTo(110.5, 0);
  });
  it('polilinha vazia = infinito; um ponto só = distância até ele', () => {
    expect(distanceToPathM(at(-23.5), [])).toBe(Infinity);
    expect(distanceToPathM(at(-23.548), [at(-23.549)])).toBeCloseTo(distanceM(at(-23.548), at(-23.549)), 6);
  });
  it('polilinha: menor distância entre todos os segmentos', () => {
    const path = [at(-23.55, -46.64), at(-23.55, -46.63), at(-23.54, -46.63)]; // em "L"
    expect(distanceToPathM(at(-23.545, -46.63), path)).toBeLessThan(0.5);
    expect(distanceToPathM(at(-23.55, -46.635), path)).toBeLessThan(0.5);
    expect(distanceToPathM(at(-23.545, -46.631), path)).toBeCloseTo(102, -1);
  });
  it('legPath: perna a pé é a reta origem → destino', () => {
    expect(legPath(walk1)).toEqual([at(ORIGIN.lat), at(STOPS[0]!.lat)]);
  });
  it('legPath: perna de ônibus usa o trajeto da linha', () => {
    expect(legPath(bus)).toHaveLength(5);
    expect(legPath(bus)[4]).toEqual(at(-23.541));
  });
  it('legPath: ônibus sem trajeto suficiente cai para a reta entre os pontos', () => {
    expect(legPath({ ...bus, path: [[-23.549, LNG]] })).toEqual([at(-23.549), at(-23.541)]);
    expect(legPath({ ...bus, path: [] })).toEqual([at(-23.549), at(-23.541)]);
  });
});

describe('F-01 — estado inicial', () => {
  it('começa a pé até o ponto quando a primeira perna é a pé', () => {
    const s = initialState(plan);
    expect(s).toMatchObject({
      status: 'walking_to_stop',
      legIndex: 0,
      boarding: null,
      offRouteCount: 0,
      distanceM: 0,
      warnedLegs: [],
      startedAt: null,
      last: null,
    });
  });
  it('só uma perna a pé: já está "chegando"', () => {
    expect(initialState({ legs: [walk2], destination: DEST }).status).toBe('arriving');
  });
  it('primeira perna de ônibus: aguardando no ponto', () => {
    expect(initialState({ legs: [bus, walk2], destination: DEST }).status).toBe('waiting');
  });
  it('plano sem pernas: chegando', () => {
    expect(initialState({ legs: [], destination: DEST }).status).toBe('arriving');
  });
});

describe('F-01 — velocidade e paradas restantes', () => {
  it('usa a velocidade informada pelo GPS', () => {
    expect(speedOf(null, rd(-23.5, 1000, 32))).toBe(32);
    expect(speedOf(rd(-23.6, 0), rd(-23.5, 1000, 0))).toBe(0);
  });
  it('sem velocidade do GPS calcula pela distância entre leituras', () => {
    // ~110,5 m em 10 s ≈ 39,8 km/h
    expect(speedOf(rd(-23.549, 0), rd(-23.548, 10_000))).toBeCloseTo(39.8, 0);
  });
  it('velocidade negativa do GPS é ignorada (calcula)', () => {
    expect(speedOf(rd(-23.549, 0), rd(-23.548, 10_000, -1))).toBeGreaterThan(30);
  });
  it('sem leitura anterior ou com tempo que não avança: 0', () => {
    expect(speedOf(null, rd(-23.5, 1000))).toBe(0);
    expect(speedOf(rd(-23.549, 5000), rd(-23.548, 5000))).toBe(0);
    expect(speedOf(rd(-23.549, 6000), rd(-23.548, 5000))).toBe(0);
  });
  it('stopsLeft conta a partir da parada mais próxima', () => {
    expect(stopsLeft(bus, at(-23.549))).toBe(4);
    expect(stopsLeft(bus, at(-23.5452))).toBe(2);
    expect(stopsLeft(bus, at(-23.541))).toBe(0);
  });
  it('stopsLeft: sem lista de paradas (ou só uma) é null', () => {
    expect(stopsLeft({ ...bus, stops: undefined }, at(-23.549))).toBeNull();
    expect(stopsLeft({ ...bus, stops: [STOPS[0]!] }, at(-23.549))).toBeNull();
  });
  it('stopsLeft: destino fora da lista usa a última parada', () => {
    expect(stopsLeft({ ...bus, to: { id: 99, name: 'X', lat: 0, lng: 0 } }, at(-23.547))).toBe(3);
  });
  it('stopsLeft: destino no meio da lista', () => {
    expect(stopsLeft({ ...bus, to: STOPS[2]! }, at(-23.549))).toBe(2);
  });
});

describe('F-01 — step: distância e imutabilidade', () => {
  it('marca o início na primeira leitura e soma a distância percorrida', () => {
    const { state } = run(plan, initialState(plan), [rd(-23.55, 1000, 4), rd(-23.5497, 6000, 4), rd(-23.5494, 11_000, 4)]);
    expect(state.startedAt).toBe(1000);
    expect(state.distanceM).toBeCloseTo(distanceM(at(-23.55), at(-23.5494)), 0);
    expect(state.last).toEqual(rd(-23.5494, 11_000, 4));
  });
  it(`ignora saltos do GPS maiores que ${MAX_JUMP_M} m na distância`, () => {
    const s0 = { ...initialState(plan), last: rd(-23.55, 0, 4), distanceM: 5 };
    const { state } = step(plan, s0, rd(-23.53, 5000, 4)); // ~2,2 km
    expect(state.distanceM).toBe(5);
    expect(state.last?.lat).toBe(-23.53);
  });
  it('não altera o estado recebido', () => {
    const s0 = { ...waitingOnBus(), warnedLegs: [] as number[] };
    const frozen = JSON.stringify(s0);
    step(plan, s0, rd(-23.542, 1000, 25));
    expect(JSON.stringify(s0)).toBe(frozen);
  });
  it('depois de chegar, novas leituras não mudam nada', () => {
    const s0: TripState = { ...initialState(plan), status: 'arrived' };
    const out = step(plan, s0, rd(-23.55, 1000, 30));
    expect(out.state).toBe(s0);
    expect(out.events).toEqual([]);
  });
});

describe('F-01 — perna a pé', () => {
  it('chegar ao ponto termina a perna e passa a aguardar o ônibus', () => {
    const { state, events } = step(plan, initialState(plan), rd(-23.5491, 1000, 4));
    expect(events).toEqual([{ type: 'leg_done', legIndex: 0 }]);
    expect(state).toMatchObject({ status: 'waiting', legIndex: 1, boarding: null });
  });
  it('longe do fim da perna continua caminhando', () => {
    const { state, events } = step(plan, initialState(plan), rd(-23.5496, 1000, 4));
    expect(events).toEqual([]);
    expect(state.status).toBe('walking_to_stop');
  });
  it('a pé até um ponto seguido de outra perna a pé: continua caminhando', () => {
    const p: TripPlan = { legs: [walk1, { type: 'walk', from: STOPS[0]!, to: STOPS[1]! }, walk2], destination: DEST };
    expect(step(p, initialState(p), rd(-23.549, 1000, 4)).state).toMatchObject({ status: 'walking_to_stop', legIndex: 1 });
  });
  it('a pé até o ponto antes da última perna a pé: chegando', () => {
    const p: TripPlan = { legs: [walk1, walk2], destination: DEST };
    expect(step(p, initialState(p), rd(-23.549, 1000, 4)).state).toMatchObject({ status: 'arriving', legIndex: 1 });
  });
});

describe('F-01 — embarque (US50)', () => {
  it('parado no ponto continua aguardando', () => {
    const { state, events } = step(plan, waitingOnBus(), rd(-23.549, 1000, 0));
    expect(state.status).toBe('waiting');
    expect(events).toEqual([]);
  });
  it('velocidade de veículo indica embarque ainda não confirmado', () => {
    const { state, events } = step(plan, waitingOnBus(), rd(-23.5485, 1000, 20));
    expect(state).toMatchObject({ status: 'on_board', boarding: 'unconfirmed' });
    expect(events).toEqual([{ type: 'boarded', legIndex: 1, lineCode: '101', check: 'unconfirmed' }]);
  });
  it('velocidade calculada entre leituras também confirma o embarque', () => {
    const s0 = { ...waitingOnBus(), last: rd(-23.549, 0) };
    expect(step(plan, s0, rd(-23.5485, 5000)).state.status).toBe('on_board');
  });
  it('veículo da linha por perto e no trajeto valida o embarque', () => {
    const vehicles: NearbyVehicle[] = [{ lineId: 10, lat: -23.5485, lng: LNG }];
    const { state, events } = step(plan, waitingOnBus(), rd(-23.5484, 1000, 20), { vehicles });
    expect(state.boarding).toBe('validated');
    expect(events.map((e) => e.type === 'boarded' && e.check)).toEqual(['unconfirmed', 'validated']);
  });
  it('veículo de outra linha não valida', () => {
    const vehicles: NearbyVehicle[] = [{ lineId: 99, lat: -23.5485, lng: LNG }];
    expect(step(plan, waitingOnBus(), rd(-23.5484, 1000, 20), { vehicles }).state.boarding).toBe('unconfirmed');
  });
  it('veículo da linha longe demais não valida', () => {
    const vehicles: NearbyVehicle[] = [{ lineId: 10, lat: -23.546, lng: LNG }];
    expect(step(plan, waitingOnBus(), rd(-23.5484, 1000, 20), { vehicles }).state.boarding).toBe('unconfirmed');
  });
  it('validado permanece validado sem novo evento', () => {
    const s0: TripState = { ...waitingOnBus(), status: 'on_board', boarding: 'validated' };
    const { state, events } = step(plan, s0, rd(-23.548, 1000, 20));
    expect(state.boarding).toBe('validated');
    expect(events).toEqual([]);
  });
  it('no trajeto de outra linha e longe do esperado: ônibus errado', () => {
    const otherLng = -46.635; // ~510 m a oeste
    const otherShapes: OtherShape[] = [
      {
        lineId: 20,
        lineCode: '202',
        path: [
          [-23.55, otherLng],
          [-23.54, otherLng],
        ],
      },
    ];
    const s0: TripState = { ...waitingOnBus(), status: 'on_board', boarding: 'unconfirmed' };
    const { state, events } = step(plan, s0, rd(-23.548, 1000, 20, otherLng), { otherShapes });
    expect(state).toMatchObject({ boarding: 'wrong_bus', wrongLineCode: '202', status: 'on_board' });
    expect(events).toContainEqual({ type: 'wrong_bus', legIndex: 1, expected: '101', actual: '202' });
  });
  it('trajeto da própria linha na lista de "outras" não conta como ônibus errado', () => {
    const otherLng = -46.635;
    const otherShapes: OtherShape[] = [
      {
        lineId: 10,
        lineCode: '101',
        path: [
          [-23.55, otherLng],
          [-23.54, otherLng],
        ],
      },
    ];
    const s0: TripState = { ...waitingOnBus(), status: 'on_board', boarding: 'unconfirmed' };
    expect(step(plan, s0, rd(-23.548, 1000, 20, otherLng), { otherShapes }).state.boarding).toBe('unconfirmed');
  });
});

describe('F-01 — descer e chegar (US51)', () => {
  const onBoard = (): TripState => ({ ...waitingOnBus(), status: 'on_board', boarding: 'unconfirmed' });
  it('a 400 m do fim avisa para se preparar, uma vez só por perna', () => {
    const first = step(plan, onBoard(), rd(-23.5444, 1000, 20));
    expect(first.events).toContainEqual({ type: 'get_off_soon', legIndex: 1, stopName: 'Parada 5' });
    expect(first.state).toMatchObject({ status: 'arriving', warnedLegs: [1] });
    const second = step(plan, first.state, rd(-23.5435, 6000, 20));
    expect(second.events.filter((e) => e.type === 'get_off_soon')).toEqual([]);
  });
  it('a 1 parada do fim também avisa (mesmo longe em metros)', () => {
    const far = STOPS.map((s, i) => ({ ...s, lat: -23.6 + i * 0.01 }));
    const longBus: TripLeg = { ...bus, from: far[0]!, to: far[4]!, path: far.map((s) => [s.lat, s.lng]), stops: far };
    const p: TripPlan = { legs: [longBus, walk2], destination: DEST };
    const s0: TripState = { ...initialState(p), status: 'on_board', boarding: 'unconfirmed' };
    expect(step(p, s0, rd(-23.57, 1000, 25)).events).toContainEqual(expect.objectContaining({ type: 'get_off_soon' }));
    expect(step(p, s0, rd(-23.58, 1000, 25)).events).toEqual([]);
  });
  it('no ponto final da perna termina a perna e segue para a última caminhada', () => {
    const s0: TripState = { ...onBoard(), status: 'arriving', warnedLegs: [1], boarding: 'validated' };
    const { state, events } = step(plan, s0, rd(-23.5411, 1000, 3));
    expect(events).toEqual([{ type: 'leg_done', legIndex: 1 }]);
    expect(state).toMatchObject({ status: 'arriving', legIndex: 2, boarding: null, wrongLineCode: null });
  });
  it('ônibus seguido de ônibus: baldeação', () => {
    const bus2: TripLeg = {
      ...bus,
      line: { id: 11, code: '202' },
      from: STOPS[4]!,
      to: { id: 9, name: 'Fim', lat: -23.53, lng: LNG },
      path: [
        [-23.541, LNG],
        [-23.53, LNG],
      ],
      stops: undefined,
    };
    const p: TripPlan = { legs: [bus, bus2], destination: { name: 'Fim', lat: -23.53, lng: LNG } };
    const s0: TripState = { ...initialState(p), status: 'arriving', warnedLegs: [0] };
    const { state } = step(p, s0, rd(-23.541, 1000, 3));
    expect(state).toMatchObject({ status: 'transfer', legIndex: 1 });
    expect(statusText(p, state)).toBe('Baldeação: pegue a linha 202 em Parada 5');
    // Na baldeação, a velocidade de veículo embarca na segunda linha
    expect(step(p, state, rd(-23.5405, 6000, 22)).events).toContainEqual({
      type: 'boarded',
      legIndex: 1,
      lineCode: '202',
      check: 'unconfirmed',
    });
  });
  it(`a ${ARRIVED_M} m do destino: chegou`, () => {
    const s0: TripState = { ...initialState(plan), legIndex: 2, status: 'arriving', offRouteCount: 2, offRouteSince: 500 };
    const { state, events } = step(plan, s0, rd(-23.5402, 1000, 4));
    expect(events).toEqual([{ type: 'arrived' }]);
    expect(state).toMatchObject({ status: 'arrived', offRouteCount: 0, offRouteSince: null });
  });
  it('chegar ao destino vale mesmo no meio de outra perna', () => {
    expect(step(plan, initialState(plan), rd(-23.54, 1000, 4)).state.status).toBe('arrived');
  });
  it('perna inexistente (índice além do plano) só registra a leitura', () => {
    const s0: TripState = { ...initialState(plan), legIndex: 9 };
    const { state, events } = step(plan, s0, rd(-23.545, 1000, 4));
    expect(events).toEqual([]);
    expect(state.last?.lat).toBe(-23.545);
  });
});

describe('F-01 — fora do trajeto (US53)', () => {
  const offLng = -46.64; // ~1 km a oeste do trajeto
  it(`precisa de ${OFF_ROUTE_READINGS} leituras longe e ${OFF_ROUTE_MIN_MS / 1000} s`, () => {
    const quick = run(plan, initialState(plan), [
      rd(-23.5495, 0, 4, offLng),
      rd(-23.5495, 5000, 4, offLng),
      rd(-23.5495, 10_000, 4, offLng),
    ]);
    expect(quick.state.status).toBe('walking_to_stop');
    expect(quick.state.offRouteCount).toBe(3);
    expect(quick.state.offRouteSince).toBe(0);
    expect(quick.events).toEqual([]);
  });
  it('duas leituras longe não bastam, mesmo com muito tempo', () => {
    const r = run(plan, initialState(plan), [rd(-23.5495, 0, 4, offLng), rd(-23.5495, 120_000, 4, offLng)]);
    expect(r.state.status).toBe('walking_to_stop');
  });
  it('três leituras longe por 30 s: sai do trajeto, uma vez só', () => {
    const r = run(plan, initialState(plan), [
      rd(-23.5495, 0, 4, offLng),
      rd(-23.5495, 15_000, 4, offLng),
      rd(-23.5495, 30_000, 4, offLng),
      rd(-23.5495, 45_000, 4, offLng),
    ]);
    expect(r.state).toMatchObject({ status: 'off_route', beforeOffRoute: 'walking_to_stop' });
    expect(r.events).toEqual([{ type: 'off_route' }]);
    expect(statusText(plan, r.state)).toBe('Você saiu do trajeto');
  });
  it('uma leitura de volta no trajeto zera a contagem', () => {
    const r = run(plan, initialState(plan), [
      rd(-23.5495, 0, 4, offLng),
      rd(-23.5495, 15_000, 4, offLng),
      rd(-23.5495, 20_000, 4),
      rd(-23.5495, 40_000, 4, offLng),
    ]);
    expect(r.state).toMatchObject({ status: 'walking_to_stop', offRouteCount: 1, offRouteSince: 40_000 });
  });
  it('voltar ao trajeto restaura o estado anterior', () => {
    const s0: TripState = { ...waitingOnBus(), status: 'off_route', beforeOffRoute: 'waiting', offRouteCount: 5, offRouteSince: 0 };
    const { state, events } = step(plan, s0, rd(-23.549, 60_000, 0));
    expect(events).toEqual([{ type: 'back_on_route' }]);
    expect(state).toMatchObject({ status: 'waiting', beforeOffRoute: null, offRouteCount: 0, offRouteSince: null });
  });
  it('sem estado anterior guardado volta a "caminhando"', () => {
    const s0: TripState = { ...initialState(plan), status: 'off_route', beforeOffRoute: null };
    expect(step(plan, s0, rd(-23.5495, 1000, 4)).state.status).toBe('walking_to_stop');
  });
  it('fora do trajeto não processa embarque nem fim de perna', () => {
    const s0: TripState = { ...waitingOnBus(), status: 'off_route', beforeOffRoute: 'waiting', offRouteCount: 3, offRouteSince: 0 };
    const { state, events } = step(plan, s0, rd(-23.545, 60_000, 30, offLng));
    expect(state.status).toBe('off_route');
    expect(events).toEqual([]);
  });
});

describe('F-04 — recálculo', () => {
  it('pode recalcular na primeira vez e depois de 1 minuto', () => {
    expect(canRecalculate(null, 0)).toBe(true);
    expect(canRecalculate(1000, 1000 + RECALC_MIN_INTERVAL_MS - 1)).toBe(false);
    expect(canRecalculate(1000, 1000 + RECALC_MIN_INTERVAL_MS)).toBe(true);
  });
});

describe('F-02 — texto da faixa de status', () => {
  const s = (patch: Partial<TripState>): TripState => ({ ...initialState(plan), ...patch });
  it.each<[Partial<TripState>, string]>([
    [{ status: 'walking_to_stop' }, 'Caminhe até Parada 1'],
    [{ status: 'waiting', legIndex: 1 }, 'Aguarde a linha 101 em Parada 1'],
    [{ status: 'transfer', legIndex: 1 }, 'Baldeação: pegue a linha 101 em Parada 1'],
    [{ status: 'on_board', legIndex: 1, boarding: 'validated' }, 'Você está no ônibus certo (101)'],
    [{ status: 'on_board', legIndex: 1, boarding: 'wrong_bus' }, 'Parece que este não é o ônibus 101'],
    [{ status: 'on_board', legIndex: 1, boarding: 'unconfirmed' }, 'Aguardando confirmação do embarque'],
    [{ status: 'arriving', legIndex: 1 }, 'Prepare-se para descer em Parada 5'],
    [{ status: 'arriving', legIndex: 2 }, 'Quase lá: Trabalho'],
    [{ status: 'arrived', legIndex: 2 }, 'Você chegou: Trabalho'],
    [{ status: 'off_route' }, 'Você saiu do trajeto'],
  ])('%j → %s', (patch, text) => {
    expect(statusText(plan, s(patch))).toBe(text);
  });
  it('textos genéricos quando a perna não combina com o status', () => {
    expect(statusText(plan, s({ status: 'walking_to_stop', legIndex: 9 }))).toBe('Caminhando');
    expect(statusText(plan, s({ status: 'waiting', legIndex: 0 }))).toBe('Aguardando');
    expect(statusText(plan, s({ status: 'transfer', legIndex: 0 }))).toBe('Baldeação');
    expect(statusText(plan, s({ status: 'on_board', legIndex: 0 }))).toBe('Em viagem');
  });
});

describe('F-01 — plano a partir do planejador', () => {
  it('copia as pernas e mantém o destino', () => {
    const legs = [
      { type: 'walk' as const, from: ORIGIN, to: STOPS[0]!, distanceM: 111 },
      { type: 'bus' as const, line: { id: 10, code: '101', color: '#123456' }, from: STOPS[0]!, to: STOPS[4]!, path: bus.path },
    ];
    const p = planFromOption(legs, DEST);
    expect(p.destination).toBe(DEST);
    expect(p.legs).toEqual(legs);
    expect(p.legs[0]).not.toBe(legs[0]);
    expect(initialState(p).status).toBe('walking_to_stop');
  });
});

describe('F-02 — modo demonstração', () => {
  const readings = simulateReadings(plan, 0);
  it('leituras a cada 5 s, terminando paradas no destino', () => {
    expect(readings.length).toBeGreaterThan(20);
    readings.slice(1).forEach((r, i) => expect(r.t - readings[i]!.t).toBe(5000));
    expect(readings.at(-1)).toEqual({ lat: DEST.lat, lng: DEST.lng, t: readings.at(-2)!.t + 5000, speedKmh: 0 });
  });
  it('a pé a 5 km/h, ônibus a 25 km/h e duas leituras paradas no ponto', () => {
    const speeds = new Set(readings.map((r) => r.speedKmh));
    expect([...speeds].sort()).toEqual([0, 25, 5]);
    const firstBus = readings.findIndex((r) => r.speedKmh === 25);
    expect(readings[firstBus - 1]).toMatchObject({ speedKmh: 0, lat: STOPS[0]!.lat });
    expect(readings[firstBus - 2]).toMatchObject({ speedKmh: 0, lat: STOPS[0]!.lat });
  });
  it('intervalo configurável', () => {
    const r = simulateReadings(plan, 1000, 10);
    expect(r[0]!.t).toBe(11_000);
    expect(r.length).toBeLessThan(readings.length);
  });
  it('de ponta a ponta: embarca, avisa, desce e chega sem sair do trajeto', () => {
    const { state, events } = run(plan, initialState(plan), readings);
    const types = events.map((e) => e.type);
    expect(state.status).toBe('arrived');
    expect(types).not.toContain('off_route');
    expect(types).not.toContain('wrong_bus');
    expect(types.filter((t) => t === 'leg_done')).toHaveLength(2);
    expect(types.filter((t) => t === 'get_off_soon')).toHaveLength(1);
    expect(types.at(-1)).toBe('arrived');
    expect(types.indexOf('boarded')).toBeLessThan(types.indexOf('get_off_soon'));
    // Distância percorrida ≈ comprimento do trajeto (~1,1 km)
    expect(state.distanceM).toBeGreaterThan(1000);
    expect(state.distanceM).toBeLessThan(1200);
  });
  it('plano sem pernas: só a leitura do destino', () => {
    expect(simulateReadings({ legs: [], destination: DEST }, 0)).toEqual([{ lat: DEST.lat, lng: DEST.lng, t: 5000, speedKmh: 0 }]);
  });
});
