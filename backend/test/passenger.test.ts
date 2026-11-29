import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { award, awardBoarding, awardRating, BOARDING_DAILY_MAX, POINTS } from '../src/modules/gamification/rules.js';
import { savingsVsCar } from '../src/modules/fares/fares.js';
import { insertServiceAlert } from '../src/modules/realtime/service-alerts.js';
import { MAX_ROUTES } from '../src/modules/routes/custom-routes.js';
import { MAX_SUGGESTIONS_PER_DAY } from '../src/modules/suggestions/routes.js';
import { auth, FIXED_NOW, lineId, registerAndLogin, useTestApp } from './helpers.js';

const ctx = useTestApp({ withNetwork: true });
const api = () => request(ctx.app);
const minutes = (m: number) => new Date(FIXED_NOW.getTime() + m * 60_000);

async function stopsOf(code: string) {
  const res = await api()
    .get(`/api/v1/lines/${await lineId(ctx, code)}`)
    .expect(200);
  return res.body.data as { id: number; stops: { id: number; name: string; offsetMin: number }[] };
}

/** Cria zonas A/B/C e põe todas as paradas numa zona. Devolve os ids. */
async function zones(allStopsIn?: 'A' | 'B' | 'C') {
  const ids: Record<string, number> = {};
  for (const [code, fare] of [
    ['A', 500],
    ['B', 590],
    ['C', 710],
  ] as const) {
    const { rows } = await ctx.deps.db.query<{ id: number }>(
      'INSERT INTO fare_zones (code, name, fare_cents) VALUES ($1, $2, $3) RETURNING id',
      [code, `Zona ${code}`, fare],
    );
    ids[code] = rows[0]!.id;
  }
  if (allStopsIn) {
    await ctx.deps.db.query('UPDATE stops SET zone_id = $1', [ids[allStopsIn]]);
    ctx.app.cache.invalidate();
  }
  return ids as { A: number; B: number; C: number };
}

const waitFor = async <T>(fn: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
  for (let i = 0; i < 50; i++) {
    const v = await fn();
    if (ok(v)) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  return fn();
};

describe('US41 — tarifas (/fares) e custo no planejador', () => {
  it('lista as zonas da mais barata para a mais cara e a janela de integração', async () => {
    await zones();
    const res = await api().get('/api/v1/fares').expect(200);
    expect(res.body.data).toEqual({
      zones: [
        { id: expect.any(Number), code: 'A', name: 'Zona A', fareCents: 500 },
        { id: expect.any(Number), code: 'B', name: 'Zona B', fareCents: 590 },
        { id: expect.any(Number), code: 'C', name: 'Zona C', fareCents: 710 },
      ],
      transferWindowMin: 120,
    });
  });

  it('o planejador devolve costCents pela zona das paradas', async () => {
    await zones('B');
    const l = await stopsOf('175');
    const res = await api().get(`/api/v1/plan?fromStopId=${l.stops[0]!.id}&toStopId=${l.stops[8]!.id}`).expect(200);
    expect(res.body.data.options.length).toBeGreaterThan(0);
    for (const o of res.body.data.options) expect(o.costCents).toBe(590);
  });

  it('parada sem zona usa a "minha zona" (zoneId) ou a tarifa mais barata', async () => {
    const z = await zones();
    const l = await stopsOf('175');
    const url = `/api/v1/plan?fromStopId=${l.stops[0]!.id}&toStopId=${l.stops[8]!.id}`;
    expect((await api().get(url).expect(200)).body.data.options[0].costCents).toBe(500);
    expect((await api().get(`${url}&zoneId=${z.C}`).expect(200)).body.data.options[0].costCents).toBe(710);
  });

  it('sem zonas cadastradas o custo é zero', async () => {
    const l = await stopsOf('175');
    const res = await api().get(`/api/v1/plan?fromStopId=${l.stops[0]!.id}&toStopId=${l.stops[8]!.id}`).expect(200);
    expect(res.body.data.options[0].costCents).toBe(0);
  });

  it('US38 — linha em manutenção agora fica fora do planejador', async () => {
    const l = await stopsOf('175');
    const url = `/api/v1/plan?fromStopId=${l.stops[0]!.id}&toStopId=${l.stops[8]!.id}`;
    const before = await api().get(url).expect(200);
    const uses175 = (opts: { legs: { type: string; line?: { code: string } }[] }[]) =>
      opts.some((o) => o.legs.some((leg) => leg.type === 'bus' && leg.line?.code === '175'));
    expect(uses175(before.body.data.options)).toBe(true);
    await insertServiceAlert(ctx.deps.db, {
      lineId: l.id,
      kind: 'maintenance',
      title: 'Obra',
      message: 'Sem ônibus',
      startsAt: minutes(-30),
      endsAt: minutes(120),
    });
    ctx.app.services.alerts.invalidate();
    const after = await api().get(url).expect(200);
    expect(uses175(after.body.data.options)).toBe(false);
    const line = await api().get(`/api/v1/lines/${l.id}`).expect(200);
    expect(line.body.data.inMaintenance).toBe(true);
  });
});

describe('RF77 — economia no dashboard', () => {
  it('estima a economia do mês em relação ao carro com a tarifa da zona', async () => {
    await zones('C');
    const { token } = await registerAndLogin(ctx);
    const l = await stopsOf('175');
    const trips = [];
    for (const dest of [11, 6]) {
      const res = await api()
        .post('/api/v1/me/trips')
        .set(auth(token))
        .send({ lineId: l.id, originStopId: l.stops[0]!.id, destStopId: l.stops[dest]!.id })
        .expect(201);
      trips.push({ distanceM: res.body.data.distanceM, durationMin: res.body.data.durationMin, fareCents: 710 });
    }
    // viagem do mês passado não conta
    await api()
      .post('/api/v1/me/trips')
      .set(auth(token))
      .send({ lineId: l.id, originStopId: l.stops[0]!.id, destStopId: l.stops[3]!.id })
      .expect(201);
    await ctx.deps.db.query("UPDATE trips SET created_at = created_at - interval '40 days' WHERE dest_stop_id = $1", [l.stops[3]!.id]);
    const dash = await api().get('/api/v1/me/dashboard').set(auth(token)).expect(200);
    expect(dash.body.data.savings).toEqual(savingsVsCar(trips));
    expect(dash.body.data.savings.trips).toBe(2);
    expect(dash.body.data.savings.moneyCents).toBeGreaterThan(0);
  });
});

describe('US52 — rotas personalizadas', () => {
  it('cria com trecho de ônibus e de caminhada, lista, detalha, edita e apaga', async () => {
    const { token } = await registerAndLogin(ctx);
    const l = await stopsOf('175');
    const other = await stopsOf('E50');
    const stopIds = [l.stops[0]!.id, l.stops[5]!.id, other.stops.at(-1)!.id];
    const res = await api().post('/api/v1/me/routes').set(auth(token)).send({ name: ' Casa → trabalho ', stopIds }).expect(201);
    const route = res.body.data;
    expect(route.name).toBe('Casa → trabalho');
    expect(route.stops.map((s: { id: number }) => s.id)).toEqual(stopIds);
    // escolhe a linha direta mais rápida entre as duas paradas
    expect(route.segments[0]).toMatchObject({ type: 'bus', fromStopId: stopIds[0], toStopId: stopIds[1] });
    expect(route.segments[0].rideMin).toBeLessThanOrEqual(l.stops[5]!.offsetMin);
    expect(route.segments[0].nextDepartures.length).toBeGreaterThan(0);
    expect(route.segments[1]).toMatchObject({ type: 'walk', fromStopId: stopIds[1], toStopId: stopIds[2] });
    expect(typeof route.segments[1].long).toBe('boolean');
    expect(route.totalMin).toBeGreaterThan(0);

    const list = await api().get('/api/v1/me/routes').set(auth(token)).expect(200);
    expect(list.body.data).toEqual([expect.objectContaining({ id: route.id, name: 'Casa → trabalho' })]);
    expect(list.body.data[0].segments).toBeUndefined();

    const detail = await api().get(`/api/v1/me/routes/${route.id}`).set(auth(token)).expect(200);
    expect(detail.body.data.segments).toHaveLength(2);

    const put = await api()
      .put(`/api/v1/me/routes/${route.id}`)
      .set(auth(token))
      .send({ name: 'Volta', stopIds: [stopIds[1], stopIds[0]] })
      .expect(200);
    expect(put.body.data).toMatchObject({ name: 'Volta', stops: [{ id: stopIds[1] }, { id: stopIds[0] }] });

    await api().delete(`/api/v1/me/routes/${route.id}`).set(auth(token)).expect(204);
    await api().get(`/api/v1/me/routes/${route.id}`).set(auth(token)).expect(404);
    await api().delete(`/api/v1/me/routes/${route.id}`).set(auth(token)).expect(404);
  });

  it('valida nome, quantidade, repetição seguida e paradas inexistentes', async () => {
    const { token } = await registerAndLogin(ctx);
    const l = await stopsOf('175');
    const [a, b] = [l.stops[0]!.id, l.stops[1]!.id];
    await api()
      .post('/api/v1/me/routes')
      .set(auth(token))
      .send({ name: '', stopIds: [a, b] })
      .expect(422);
    await api()
      .post('/api/v1/me/routes')
      .set(auth(token))
      .send({ name: 'x'.repeat(61), stopIds: [a, b] })
      .expect(422);
    await api()
      .post('/api/v1/me/routes')
      .set(auth(token))
      .send({ name: 'R', stopIds: [a] })
      .expect(422);
    await api()
      .post('/api/v1/me/routes')
      .set(auth(token))
      .send({ name: 'R', stopIds: Array.from({ length: 16 }, (_, i) => (i % 2 ? a : b)) })
      .expect(422);
    await api()
      .post('/api/v1/me/routes')
      .set(auth(token))
      .send({ name: 'R', stopIds: [a, a, b] })
      .expect(422);
    const missing = await api()
      .post('/api/v1/me/routes')
      .set(auth(token))
      .send({ name: 'R', stopIds: [a, 999999] })
      .expect(400);
    expect(missing.body.error.message).toMatch(/999999/);
  });

  it(`no máximo ${MAX_ROUTES} rotas; rota de outra pessoa → 404`, async () => {
    const { token, id } = await registerAndLogin(ctx);
    const l = await stopsOf('175');
    for (let i = 0; i < MAX_ROUTES; i++)
      await ctx.deps.db.query('INSERT INTO custom_routes (user_id, name) VALUES ($1, $2)', [id, `R${i}`]);
    const full = await api()
      .post('/api/v1/me/routes')
      .set(auth(token))
      .send({ name: 'Mais uma', stopIds: [l.stops[0]!.id, l.stops[1]!.id] })
      .expect(409);
    expect(full.body.error.code).toBe('too_many_routes');

    const { rows } = await ctx.deps.db.query<{ id: string }>('SELECT id FROM custom_routes LIMIT 1');
    const other = await registerAndLogin(ctx, { email: 'b@email.com' });
    await api().get(`/api/v1/me/routes/${rows[0]!.id}`).set(auth(other.token)).expect(404);
    await api()
      .put(`/api/v1/me/routes/${rows[0]!.id}`)
      .set(auth(other.token))
      .send({ name: 'X', stopIds: [l.stops[0]!.id, l.stops[1]!.id] })
      .expect(404);
    await api().delete(`/api/v1/me/routes/${rows[0]!.id}`).set(auth(other.token)).expect(404);
    await api().get('/api/v1/me/routes/123').set(auth(token)).expect(422);
  });
});

describe('RF42/RF43 — sugestões de melhoria', () => {
  it('registra com protocolo, notifica e lista', async () => {
    const { token } = await registerAndLogin(ctx);
    const res = await api()
      .post('/api/v1/me/suggestions')
      .set(auth(token))
      .send({ category: 'line', message: '  Mais ônibus no horário de pico  ' })
      .expect(201);
    expect(res.body.data).toEqual({
      id: expect.any(String),
      protocol: expect.stringMatching(/^SUG-2026-\d{5}$/),
      category: 'line',
      categoryLabel: 'Linha',
      message: 'Mais ônibus no horário de pico',
      status: 'received',
      statusLabel: 'Recebida',
      createdAt: FIXED_NOW.toISOString(),
    });
    const second = await api()
      .post('/api/v1/me/suggestions')
      .set(auth(token))
      .send({ category: 'app', message: 'Modo escuro automático' })
      .expect(201);
    const seq = (p: string) => Number(p.slice(-5));
    expect(seq(second.body.data.protocol)).toBe(seq(res.body.data.protocol) + 1);
    const list = await api().get('/api/v1/me/suggestions').set(auth(token)).expect(200);
    expect(list.body.data).toHaveLength(2);
    const n = await api().get('/api/v1/me/notifications').set(auth(token)).expect(200);
    expect(n.body.data.items[0].body).toContain('SUG-2026-0000');
    // outra pessoa não vê
    const other = await registerAndLogin(ctx, { email: 'b@email.com' });
    expect((await api().get('/api/v1/me/suggestions').set(auth(other.token))).body.data).toEqual([]);
  });

  it('valida categoria e tamanho do texto', async () => {
    const { token } = await registerAndLogin(ctx);
    await api().post('/api/v1/me/suggestions').set(auth(token)).send({ category: 'outra', message: 'Texto suficiente aqui' }).expect(422);
    await api().post('/api/v1/me/suggestions').set(auth(token)).send({ category: 'app', message: 'curto' }).expect(422);
    await api()
      .post('/api/v1/me/suggestions')
      .set(auth(token))
      .send({ category: 'app', message: 'x'.repeat(1001) })
      .expect(422);
    await api().post('/api/v1/me/suggestions').send({ category: 'app', message: 'Texto suficiente aqui' }).expect(401);
  });

  it(`no máximo ${MAX_SUGGESTIONS_PER_DAY} por dia`, async () => {
    const { token, id } = await registerAndLogin(ctx);
    for (let i = 0; i < MAX_SUGGESTIONS_PER_DAY; i++) {
      await ctx.deps.db.query(
        "INSERT INTO suggestions (user_id, protocol, category, message, created_at) VALUES ($1, $2, 'app', 'mensagem', $3)",
        [id, `T-${i}`, minutes(-60)],
      );
    }
    await api().post('/api/v1/me/suggestions').set(auth(token)).send({ category: 'app', message: 'Mais uma sugestão' }).expect(429);
    ctx.now.value = minutes(24 * 60);
    await api().post('/api/v1/me/suggestions').set(auth(token)).send({ category: 'app', message: 'Mais uma sugestão' }).expect(201);
  });
});

describe('US57 — pontos e ranking', () => {
  it('credita uma vez por referência, notifica e mostra no extrato', async () => {
    const { token, id } = await registerAndLogin(ctx);
    expect(await award(ctx.deps.db, ctx.deps.push, { userId: id, reason: 'photo_approved', refId: 'p1', at: FIXED_NOW })).toBe(
      POINTS.photo_approved,
    );
    expect(await award(ctx.deps.db, ctx.deps.push, { userId: id, reason: 'photo_approved', refId: 'p1', at: FIXED_NOW })).toBe(0);
    expect(await award(ctx.deps.db, null, { userId: id, reason: 'suggestion_done', refId: 's1', at: FIXED_NOW })).toBe(
      POINTS.suggestion_done,
    );
    const res = await api().get('/api/v1/me/points').set(auth(token)).expect(200);
    expect(res.body.data).toMatchObject({ points: 35, level: 'Iniciante', nextLevel: 'Colaborador', pointsToNext: 15 });
    expect(res.body.data.history).toHaveLength(2);
    expect(res.body.data.history[0]).toEqual({
      reason: expect.any(String),
      label: expect.any(String),
      points: expect.any(Number),
      createdAt: expect.any(String),
    });
    expect(res.body.data.rules).toContainEqual({ reason: 'rating', label: 'Avaliação com comentário', points: 3 });
    expect(res.body.data.levels).toHaveLength(4);
    // só o award com push gera notificação
    const n = await api().get('/api/v1/me/notifications').set(auth(token)).expect(200);
    expect(n.body.data.items.map((i: { title: string }) => i.title)).toEqual(['+15 pontos']);
    expect((await api().get('/api/v1/me').set(auth(token))).body.data.points).toBe(35);
  });

  it('avaliação vale pontos só com comentário de 20+ caracteres, 1 vez por linha a cada 30 dias', async () => {
    const { id } = await registerAndLogin(ctx);
    const db = ctx.deps.db;
    expect(await awardRating(db, null, id, 1, 'curto', FIXED_NOW)).toBe(0);
    expect(await awardRating(db, null, id, 1, null, FIXED_NOW)).toBe(0);
    expect(await awardRating(db, null, id, 1, 'Ônibus limpo e motorista educado', FIXED_NOW)).toBe(POINTS.rating);
    expect(await awardRating(db, null, id, 1, 'Ônibus limpo e motorista educado', minutes(60 * 24 * 10))).toBe(0);
    expect(await awardRating(db, null, id, 2, 'Outra linha, outro comentário longo', FIXED_NOW)).toBe(POINTS.rating);
    expect(await awardRating(db, null, id, 1, 'Ônibus limpo e motorista educado', minutes(60 * 24 * 31))).toBe(POINTS.rating);
  });

  it(`feedback de embarque: no máximo ${BOARDING_DAILY_MAX} por dia`, async () => {
    const { id } = await registerAndLogin(ctx);
    const got: number[] = [];
    for (let i = 0; i < BOARDING_DAILY_MAX + 1; i++) got.push(await awardBoarding(ctx.deps.db, null, id, `t${i}`, FIXED_NOW));
    expect(got).toEqual([1, 1, 1, 0]);
    expect(await awardBoarding(ctx.deps.db, null, id, 'amanha', minutes(24 * 60))).toBe(1);
  });

  it('ranking do mês e geral com nome abreviado e "isMe"', async () => {
    const a = await registerAndLogin(ctx, { name: 'Ana Paula Souza', email: 'ana@email.com' });
    const b = await registerAndLogin(ctx, { name: 'Bruno Lima', email: 'bruno@email.com' });
    await award(ctx.deps.db, null, { userId: a.id, reason: 'photo_approved', refId: 'x', at: FIXED_NOW });
    await award(ctx.deps.db, null, { userId: b.id, reason: 'suggestion_done', refId: 'y', at: FIXED_NOW });
    // pontos do mês passado só contam no geral
    await award(ctx.deps.db, null, { userId: a.id, reason: 'suggestion_done', refId: 'old', at: new Date('2026-08-10T12:00:00Z') });

    const month = await api().get('/api/v1/ranking').set(auth(a.token)).expect(200);
    expect(month.body.data).toEqual([
      expect.objectContaining({ position: 1, name: 'Bruno L.', points: 20, isMe: false }),
      expect.objectContaining({ position: 2, name: 'Ana S.', points: 15, isMe: true, level: 'Iniciante' }),
    ]);
    const all = await api().get('/api/v1/ranking?period=all').expect(200);
    expect(all.body.data.map((r: { name: string; points: number }) => [r.name, r.points])).toEqual([
      ['Ana S.', 35],
      ['Bruno L.', 20],
    ]);
    expect(JSON.stringify(all.body.data)).not.toContain('@');
    await api().get('/api/v1/ranking?period=year').expect(422);
  });
});

describe('RF25 — lugares de interesse (/pois)', () => {
  async function seedPois() {
    for (const [name, category, lat, lng] of [
      ['Hospital Perto', 'hospital', -23.187, -45.885],
      ['Farmácia Perto', 'pharmacy', -23.188, -45.886],
      ['Parque Longe', 'park', -23.23, -45.93],
    ] as const) {
      await ctx.deps.db.query('INSERT INTO pois (name, category, lat, lng) VALUES ($1, $2, $3, $4)', [name, category, lat, lng]);
    }
  }

  it('lista do mais perto para o mais longe dentro do raio', async () => {
    await seedPois();
    const res = await api().get('/api/v1/pois?lat=-23.1866&lng=-45.8847').expect(200);
    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual(['Hospital Perto', 'Farmácia Perto']);
    expect(res.body.data[0]).toEqual({
      id: expect.any(Number),
      name: 'Hospital Perto',
      category: 'hospital',
      lat: -23.187,
      lng: -45.885,
      distanceM: expect.any(Number),
    });
    expect(res.body.data[0].distanceM).toBeLessThan(res.body.data[1].distanceM);
    const wide = await api().get('/api/v1/pois?lat=-23.1866&lng=-45.8847&radius=10000').expect(200);
    expect(wide.body.data).toHaveLength(3);
  });

  it('filtra por categoria e valida parâmetros', async () => {
    await seedPois();
    const res = await api().get('/api/v1/pois?lat=-23.1866&lng=-45.8847&category=pharmacy').expect(200);
    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual(['Farmácia Perto']);
    await api().get('/api/v1/pois?lat=-23.1866').expect(422);
    await api().get('/api/v1/pois?lat=100&lng=0').expect(422);
    await api().get('/api/v1/pois?lat=0&lng=0&radius=50').expect(422);
    await api().get('/api/v1/pois?lat=0&lng=0&category=bar').expect(422);
  });
});

describe('US35 — eventos de uso (/usage) e versão da rede', () => {
  it('registra leitura de QR com ou sem login', async () => {
    const { token, id } = await registerAndLogin(ctx);
    const l = await stopsOf('175');
    const res = await api().post('/api/v1/usage').set(auth(token)).send({ kind: 'qr_scan', stopId: l.stops[0]!.id }).expect(202);
    expect(res.body.data).toEqual({ ok: true });
    await api().post('/api/v1/usage').send({ kind: 'voice_search' }).expect(202);
    const rows = await waitFor(
      async () =>
        (await ctx.deps.db.query("SELECT user_id, kind, stop_id FROM usage_events WHERE kind IN ('qr_scan', 'voice_search') ORDER BY id"))
          .rows,
      (r) => r.length === 2,
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        { user_id: id, kind: 'qr_scan', stop_id: l.stops[0]!.id },
        { user_id: null, kind: 'voice_search', stop_id: null },
      ]),
    );
  });

  it('recusa tipo de evento desconhecido', async () => {
    await api().post('/api/v1/usage').send({ kind: 'login' }).expect(422);
    await api().post('/api/v1/usage').send({ kind: 'qr_scan', stopId: -1 }).expect(422);
  });

  it('parada inexistente não derruba a resposta (o erro só vai para o log)', async () => {
    await api().post('/api/v1/usage').send({ kind: 'qr_scan', stopId: 999999 }).expect(202);
  });

  it('A-04 — toda resposta da API traz X-Network-Version igual ao do /health', async () => {
    const health = await api().get('/api/v1/health').expect(200);
    const fares = await api().get('/api/v1/fares').expect(200);
    expect(fares.headers['x-network-version']).toBe(String(health.body.data.networkVersion));
    const notFound = await api().get('/api/v1/nao-existe').expect(404);
    expect(notFound.headers['x-network-version']).toBeDefined();
    const login = await api().post('/api/v1/auth/login').send({ email: 'x@x.com', password: 'y' }).expect(401);
    expect(login.headers['x-network-version']).toBeDefined();
  });
});

describe('RF48 — resumo diário pelo monitor', () => {
  async function userWithSummary(time: string) {
    const u = await registerAndLogin(ctx);
    await api().patch('/api/v1/me/preferences').set(auth(u.token)).send({ dailySummaryTime: time }).expect(200);
    return u;
  }

  it('envia no horário escolhido, uma vez por dia, com favoritas, avisos e viagens de ontem', async () => {
    const { token } = await userWithSummary('09:00');
    const l = await stopsOf('175');
    await api().put(`/api/v1/me/favorites/${l.id}`).set(auth(token)).expect(200);
    await api()
      .post('/api/v1/me/trips')
      .set(auth(token))
      .send({ lineId: l.id, originStopId: l.stops[0]!.id, destStopId: l.stops[5]!.id })
      .expect(201);
    await ctx.deps.db.query("UPDATE trips SET created_at = created_at - interval '1 day'");
    await insertServiceAlert(ctx.deps.db, {
      lineId: l.id,
      kind: 'detour',
      title: 'Desvio',
      message: 'Obra na avenida',
      startsAt: minutes(30 * 60),
      endsAt: minutes(40 * 60),
    });
    ctx.app.services.alerts.invalidate();

    const first = await ctx.app.services.monitor.tick();
    expect(first.dailySummaries).toBe(1);
    expect((await ctx.app.services.monitor.tick()).dailySummaries).toBe(0);
    const n = await api().get('/api/v1/me/notifications?type=system').set(auth(token)).expect(200);
    const summary = n.body.data.items.find((i: { title: string }) => i.title === 'Seu resumo do dia');
    expect(summary.body).toContain('1 aviso(s) nas suas linhas (175)');
    expect(summary.body).toContain('Próximos ônibus: 175 às');
    expect(summary.body).toMatch(/Ontem: 1 viagem\(ns\), \d+ min/);
  });

  it('sem avisos diz que está tudo normal; sem favoritas, só o essencial', async () => {
    const { token } = await userWithSummary('08:30');
    const l = await stopsOf('232');
    await api().put(`/api/v1/me/favorites/${l.id}`).set(auth(token)).expect(200);
    await ctx.app.services.monitor.tick();
    const n = await api().get('/api/v1/me/notifications').set(auth(token)).expect(200);
    const summary = n.body.data.items.find((i: { title: string }) => i.title === 'Seu resumo do dia');
    expect(summary.body).toContain('Nenhum aviso nas suas linhas favoritas');
    expect(summary.body).not.toContain('Ontem');

    const other = await registerAndLogin(ctx, { email: 'b@email.com' });
    await api().patch('/api/v1/me/preferences').set(auth(other.token)).send({ dailySummaryTime: '09:00' }).expect(200);
    await ctx.app.services.monitor.tick();
    const n2 = await api().get('/api/v1/me/notifications').set(auth(other.token)).expect(200);
    expect(n2.body.data.items).toEqual([
      expect.objectContaining({ title: 'Seu resumo do dia', body: expect.stringMatching(/^Nenhuma novidade hoje/) }),
    ]);
  });

  it('fora da janela de 2 h (antes ou depois) não envia', async () => {
    await userWithSummary('09:30');
    expect((await ctx.app.services.monitor.tick()).dailySummaries).toBe(0);
    const b = await registerAndLogin(ctx, { email: 'b@email.com' });
    await api().patch('/api/v1/me/preferences').set(auth(b.token)).send({ dailySummaryTime: '06:59' }).expect(200);
    expect((await ctx.app.services.monitor.tick()).dailySummaries).toBe(0);
    // 09:30 chega: agora envia para quem escolheu 09:30
    ctx.now.value = minutes(30);
    expect((await ctx.app.services.monitor.tick()).dailySummaries).toBe(1);
  });

  it('US38 — linha favorita em manutenção não gera aviso de atraso, só o aviso de manutenção', async () => {
    const { token } = await userWithSummary('09:00');
    const l = await stopsOf('175');
    await api().put(`/api/v1/me/favorites/${l.id}`).set(auth(token)).expect(200);
    await insertServiceAlert(ctx.deps.db, {
      lineId: l.id,
      kind: 'maintenance',
      title: 'Manutenção',
      message: 'Sem circulação',
      extraDelayMin: 30,
      startsAt: minutes(-10),
      endsAt: minutes(120),
    });
    ctx.app.services.alerts.invalidate();
    const r = await ctx.app.services.monitor.tick();
    expect(r.delays).toBe(0);
    expect(r.serviceAlerts).toBe(1);
    const n = await api().get('/api/v1/me/notifications?type=service_alert').set(auth(token)).expect(200);
    expect(n.body.data.items[0].title).toBe('Manutenção programada · Linha 175');
  });
});
