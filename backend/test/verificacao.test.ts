import request from 'supertest';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { firstLastAtStop } from '../src/modules/transit/routes.js';
import { listenNetworkChanges } from '../src/modules/transit/network-listener.js';
import type { NetLine, NetworkCache } from '../src/modules/transit/network.js';
import { TEST_DB } from './global-setup.js';
import { auth, FIXED_NOW, lineId, registerAndLogin, useTestApp } from './helpers.js';

/** Verificação independente da Sprint 3: lacunas de teste encontradas (RF81, RF68, A-04 LISTEN/NOTIFY, C-03). */
const ctx = useTestApp({ withNetwork: true });
const api = () => request(ctx.app);

async function lineDetail(code: string) {
  const res = await api()
    .get(`/api/v1/lines/${await lineId(ctx, code)}`)
    .expect(200);
  return res.body.data as { id: number; firstDeparture: string; lastDeparture: string; stops: { id: number; offsetMin: number }[] };
}

async function plannedTrip(token: string) {
  const l = await lineDetail('175');
  const res = await api()
    .post('/api/v1/me/trips/planned')
    .set(auth(token))
    .send({ legs: [{ lineId: l.id, originStopId: l.stops[0]!.id, destStopId: l.stops[5]!.id }], walkMin: 0 })
    .expect(201);
  return res.body.data as { id: string; distanceM: number };
}

describe('RF81 — embarque bem/mal-sucedido (POST /me/trips/:id/outcome)', () => {
  it('"deu certo": viagem vira realizada com a distância real e rende 1 ponto', async () => {
    const { token } = await registerAndLogin(ctx);
    const trip = await plannedTrip(token);
    const res = await api()
      .post(`/api/v1/me/trips/${trip.id}/outcome`)
      .set(auth(token))
      .send({ outcome: 'ok', distanceM: 4321 })
      .expect(200);
    expect(res.body.data).toMatchObject({
      id: trip.id,
      kind: 'completed',
      boardingOutcome: 'ok',
      distanceM: 4321,
      completedAt: FIXED_NOW.toISOString(),
      pointsAwarded: 1,
    });
    const points = await api().get('/api/v1/me/points').set(auth(token)).expect(200);
    expect(points.body.data.points).toBe(1);
  });

  it('"deu certo" sem distância (ou 0) mantém a distância calculada pelo trajeto', async () => {
    const { token } = await registerAndLogin(ctx);
    const trip = await plannedTrip(token);
    const res = await api().post(`/api/v1/me/trips/${trip.id}/outcome`).set(auth(token)).send({ outcome: 'ok', distanceM: 0 }).expect(200);
    expect(res.body.data.distanceM).toBe(trip.distanceM);
  });

  it('"perdi o ônibus" e "peguei o errado" registram o resultado sem marcar como realizada', async () => {
    const { token } = await registerAndLogin(ctx);
    for (const outcome of ['missed', 'wrong_bus'] as const) {
      const trip = await plannedTrip(token);
      const res = await api().post(`/api/v1/me/trips/${trip.id}/outcome`).set(auth(token)).send({ outcome, distanceM: 999 }).expect(200);
      expect(res.body.data).toMatchObject({ kind: 'planned', boardingOutcome: outcome, completedAt: null, distanceM: trip.distanceM });
    }
  });

  it('o resultado fica gravado em trips.boarding_outcome (base da taxa de embarque do C-04)', async () => {
    const { token, id } = await registerAndLogin(ctx);
    const trip = await plannedTrip(token);
    await api().post(`/api/v1/me/trips/${trip.id}/outcome`).set(auth(token)).send({ outcome: 'missed' }).expect(200);
    const { rows } = await ctx.deps.db.query<{ boarding_outcome: string }>('SELECT boarding_outcome FROM trips WHERE user_id = $1', [id]);
    expect(rows).toEqual([{ boarding_outcome: 'missed' }]);
  });

  it('valida o resultado e a distância; viagem de outra pessoa → 404; sem login → 401', async () => {
    const a = await registerAndLogin(ctx);
    const b = await registerAndLogin(ctx, { email: 'outra@email.com' });
    const trip = await plannedTrip(a.token);
    const url = `/api/v1/me/trips/${trip.id}/outcome`;
    await api().post(url).set(auth(a.token)).send({ outcome: 'talvez' }).expect(422);
    await api().post(url).set(auth(a.token)).send({ outcome: 'ok', distanceM: -1 }).expect(422);
    await api().post(url).set(auth(a.token)).send({}).expect(422);
    await api().post('/api/v1/me/trips/abc/outcome').set(auth(a.token)).send({ outcome: 'ok' }).expect(422);
    await api().post(url).set(auth(b.token)).send({ outcome: 'ok' }).expect(404);
    await api().post(url).send({ outcome: 'ok' }).expect(401);
  });
});

describe('RF68 — primeiro e último ônibus no ponto', () => {
  it('GET /stops/:id soma os minutos até a parada ao horário da linha', async () => {
    const l = await lineDetail('175');
    const s = l.stops[5]!;
    const res = await api().get(`/api/v1/stops/${s.id}`).expect(200);
    const entry = (res.body.data.lines as { id: number; firstAtStop: string; lastAtStop: string }[]).find((x) => x.id === l.id)!;
    const add = (hhmm: string, m: number) => {
      const [h, mm] = hhmm.split(':').map(Number);
      const t = (h! * 60 + mm! + m) % 1440;
      return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    };
    expect(entry.firstAtStop).toBe(add(l.firstDeparture, s.offsetMin));
    expect(entry.lastAtStop).toBe(add(l.lastDeparture, s.offsetMin));
  });

  it('firstLastAtStop: vira a meia-noite e parada fora da linha não tem horário', () => {
    const line = {
      firstDeparture: '05:00',
      lastDeparture: '23:50',
      stops: [
        { stopId: 1, offsetMin: 0, seq: 1 },
        { stopId: 2, offsetMin: 25, seq: 2 },
      ],
    } as unknown as NetLine;
    expect(firstLastAtStop(line, 1)).toEqual({ first: '05:00', last: '23:50' });
    expect(firstLastAtStop(line, 2)).toEqual({ first: '05:25', last: '00:15' });
    expect(firstLastAtStop(line, 99)).toEqual({ first: null, last: null });
  });
});

const waitFor = async <T>(fn: () => Promise<T> | T, ok: (v: T) => boolean, tries = 100): Promise<T> => {
  for (let i = 0; i < tries; i++) {
    const v = await fn();
    if (ok(v)) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  return fn();
};

describe('A-04 — outras instâncias recarregam a rede (LISTEN network_changed)', () => {
  it('NOTIFY de outra instância recarrega o cache; o aviso da própria instância é ignorado', async () => {
    const reload = vi.fn(async () => ({}));
    const stop = listenNetworkChanges(TEST_DB, { reload } as unknown as NetworkCache, pino({ level: 'silent' }));
    try {
      // espera o LISTEN ficar ativo
      await waitFor(
        async () =>
          (await ctx.deps.db.query<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE query = 'LISTEN network_changed'"))
            .rows[0]!.n,
        (n) => n > 0,
      );
      await ctx.deps.db.query(`SELECT pg_notify('network_changed', $1)`, [String(process.pid)]);
      await ctx.deps.db.query(`SELECT pg_notify('network_changed', 'outra-instancia')`);
      await waitFor(
        () => reload.mock.calls.length,
        (n) => n > 0,
      );
      await new Promise((r) => setTimeout(r, 100));
      expect(reload).toHaveBeenCalledTimes(1);
      expect(reload).toHaveBeenCalledWith({ notify: false });
    } finally {
      await stop();
    }
  });
});

describe('C-03 — coleta de uso nas rotas do app', () => {
  const kinds = async () =>
    (
      await ctx.deps.db.query<{ kind: string; line_id: number | null; stop_id: number | null }>(
        'SELECT kind, line_id, stop_id FROM usage_events ORDER BY id',
      )
    ).rows;

  it('busca com texto, abertura de linha e de parada viram eventos; lista sem busca não', async () => {
    const l = await lineDetail('175');
    await api().get('/api/v1/lines').expect(200);
    await api().get('/api/v1/lines?q=175').expect(200);
    await api().get(`/api/v1/stops/${l.stops[0]!.id}`).expect(200);
    const rows = await waitFor(kinds, (r) => r.length >= 3);
    // lineDetail() abriu a linha 175 uma vez
    expect(rows.map((r) => r.kind).sort()).toEqual(['line_search', 'line_view', 'stop_view']);
    expect(rows.find((r) => r.kind === 'line_view')!.line_id).toBe(l.id);
    expect(rows.find((r) => r.kind === 'stop_view')!.stop_id).toBe(l.stops[0]!.id);
  });

  it('login registra o evento com o usuário', async () => {
    const { id } = await registerAndLogin(ctx);
    await api().post('/api/v1/auth/login').send({ email: 'marina@email.com', password: 'Senha@123' }).expect(200);
    const rows = await waitFor(
      async () => (await ctx.deps.db.query<{ user_id: string }>("SELECT user_id FROM usage_events WHERE kind = 'login'")).rows,
      (r) => r.length > 0,
    );
    expect(rows[0]!.user_id).toBe(id);
  });
});
