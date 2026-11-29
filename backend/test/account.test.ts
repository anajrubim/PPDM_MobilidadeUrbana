import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { auth, FIXED_NOW, lineId, registerAndLogin, useTestApp } from './helpers.js';

const ctx = useTestApp({ withNetwork: true });
const api = () => request(ctx.app);

const iso = (offsetMs: number) => new Date(FIXED_NOW.getTime() + offsetMs).toISOString();

async function zone(code: string, fareCents: number): Promise<number> {
  const { rows } = await ctx.deps.db.query<{ id: number }>(
    'INSERT INTO fare_zones (code, name, fare_cents) VALUES ($1, $2, $3) RETURNING id',
    [code, `Zona ${code}`, fareCents],
  );
  return rows[0]!.id;
}

async function stopsOf(code: string) {
  const res = await api()
    .get(`/api/v1/lines/${await lineId(ctx, code)}`)
    .expect(200);
  return res.body.data as { id: number; stops: { id: number; name: string }[] };
}

describe('US54 — preferências sincronizadas (/me/preferences)', () => {
  it('padrões na primeira leitura', async () => {
    const { token } = await registerAndLogin(ctx);
    const res = await api().get('/api/v1/me/preferences').set(auth(token)).expect(200);
    expect(res.body.data).toEqual({
      theme: 'system',
      units: 'km',
      fareZoneId: null,
      mapProvider: 'osm',
      dataSaver: false,
      autoBrightness: false,
      tts: false,
      dailySummaryTime: null,
      updatedAt: expect.any(String),
    });
  });

  it('altera vários campos e o outro aparelho lê o mesmo valor', async () => {
    const { token } = await registerAndLogin(ctx);
    const other = (await api().post('/api/v1/auth/login').send({ email: 'marina@email.com', password: 'Senha@123' })).body.data.token;
    const z = await zone('A', 500);
    const res = await api()
      .patch('/api/v1/me/preferences')
      .set(auth(token))
      .send({
        theme: 'dark',
        units: 'mi',
        mapProvider: 'carto_dark',
        dataSaver: true,
        tts: true,
        autoBrightness: true,
        dailySummaryTime: '07:30',
        fareZoneId: z,
      })
      .expect(200);
    expect(res.body.data).toMatchObject({
      theme: 'dark',
      units: 'mi',
      mapProvider: 'carto_dark',
      dataSaver: true,
      tts: true,
      dailySummaryTime: '07:30',
      fareZoneId: z,
    });
    const read = await api().get('/api/v1/me/preferences').set(auth(other)).expect(200);
    expect(read.body.data).toMatchObject({ theme: 'dark', units: 'mi', fareZoneId: z });
  });

  it('último a gravar vence, campo a campo (alteração offline mais antiga não desfaz a nova)', async () => {
    const { token } = await registerAndLogin(ctx);
    await api()
      .patch('/api/v1/me/preferences')
      .set(auth(token))
      .send({ theme: 'dark', updatedAt: iso(-60_000) })
      .expect(200);
    // aparelho que ficou offline manda tema antigo, mas unidade nova
    const res = await api()
      .patch('/api/v1/me/preferences')
      .set(auth(token))
      .send({ theme: 'light', units: 'mi', updatedAt: iso(-120_000) })
      .expect(200);
    expect(res.body.data).toMatchObject({ theme: 'dark', units: 'mi' });
    // alteração mais nova vence
    const newer = await api()
      .patch('/api/v1/me/preferences')
      .set(auth(token))
      .send({ theme: 'light', updatedAt: iso(0) })
      .expect(200);
    expect(newer.body.data.theme).toBe('light');
    const { rows } = await ctx.deps.db.query('SELECT field_updated FROM user_preferences');
    expect(rows[0].field_updated).toEqual({ theme: iso(0), units: iso(-120_000) });
  });

  it('PATCH vazio não muda nada; aceita null para limpar zona e horário', async () => {
    const { token } = await registerAndLogin(ctx);
    const z = await zone('B', 590);
    await api().patch('/api/v1/me/preferences').set(auth(token)).send({ fareZoneId: z, dailySummaryTime: '08:00' }).expect(200);
    const same = await api().patch('/api/v1/me/preferences').set(auth(token)).send({}).expect(200);
    expect(same.body.data).toMatchObject({ fareZoneId: z, dailySummaryTime: '08:00' });
    const cleared = await api()
      .patch('/api/v1/me/preferences')
      .set(auth(token))
      .send({ fareZoneId: null, dailySummaryTime: null })
      .expect(200);
    expect(cleared.body.data).toMatchObject({ fareZoneId: null, dailySummaryTime: null });
  });

  it('valida valores, zona inexistente e data no futuro', async () => {
    const { token } = await registerAndLogin(ctx);
    await api().patch('/api/v1/me/preferences').set(auth(token)).send({ theme: 'roxo' }).expect(422);
    await api().patch('/api/v1/me/preferences').set(auth(token)).send({ units: 'm' }).expect(422);
    await api().patch('/api/v1/me/preferences').set(auth(token)).send({ dailySummaryTime: '25:00' }).expect(422);
    await api().patch('/api/v1/me/preferences').set(auth(token)).send({ dataSaver: 'sim' }).expect(422);
    await api().patch('/api/v1/me/preferences').set(auth(token)).send({ theme: 'dark', updatedAt: 'ontem' }).expect(422);
    const future = await api()
      .patch('/api/v1/me/preferences')
      .set(auth(token))
      .send({ theme: 'dark', updatedAt: iso(10 * 60_000) })
      .expect(422);
    expect(future.body.error.message).toMatch(/futuro/);
    const missing = await api().patch('/api/v1/me/preferences').set(auth(token)).send({ fareZoneId: 999 }).expect(404);
    expect(missing.body.error.code).toBe('not_found');
  });

  it('exige login', async () => {
    await api().get('/api/v1/me/preferences').expect(401);
  });
});

describe('US56 — tutorial visto (/me/onboarded)', () => {
  it('marca uma vez e o /me passa a dizer onboarded', async () => {
    const { token, id } = await registerAndLogin(ctx);
    expect((await api().get('/api/v1/me').set(auth(token))).body.data.onboarded).toBe(false);
    await api().post('/api/v1/me/onboarded').set(auth(token)).expect(204);
    const first = (await ctx.deps.db.query('SELECT onboarded_at FROM users WHERE id = $1', [id])).rows[0].onboarded_at;
    await api().post('/api/v1/me/onboarded').set(auth(token)).expect(204);
    const second = (await ctx.deps.db.query('SELECT onboarded_at FROM users WHERE id = $1', [id])).rows[0].onboarded_at;
    expect(second).toEqual(first);
    expect((await api().get('/api/v1/me').set(auth(token))).body.data.onboarded).toBe(true);
  });
});

describe('RF47 — ícone e cor das favoritas', () => {
  it('personaliza e devolve favoriteIcon/favoriteColor na lista', async () => {
    const { token } = await registerAndLogin(ctx);
    const id = await lineId(ctx, '175');
    await api().put(`/api/v1/me/favorites/${id}`).set(auth(token)).expect(200);
    const res = await api().patch(`/api/v1/me/favorites/${id}`).set(auth(token)).send({ icon: 'work', color: '#1A2b3C' }).expect(200);
    expect(res.body.data).toEqual({ lineId: id, icon: 'work', color: '#1A2b3C' });
    // só a cor: o ícone continua
    const onlyColor = await api().patch(`/api/v1/me/favorites/${id}`).set(auth(token)).send({ color: '#000000' }).expect(200);
    expect(onlyColor.body.data).toEqual({ lineId: id, icon: 'work', color: '#000000' });
    const list = await api().get('/api/v1/me/favorites').set(auth(token)).expect(200);
    expect(list.body.data[0]).toMatchObject({ id, favoriteIcon: 'work', favoriteColor: '#000000' });
    // null volta ao padrão
    const reset = await api().patch(`/api/v1/me/favorites/${id}`).set(auth(token)).send({ icon: null, color: null }).expect(200);
    expect(reset.body.data).toEqual({ lineId: id, icon: null, color: null });
  });

  it('valida ícone e cor; linha que não é favorita → 404', async () => {
    const { token } = await registerAndLogin(ctx);
    const id = await lineId(ctx, '175');
    await api().patch(`/api/v1/me/favorites/${id}`).set(auth(token)).send({ icon: 'work' }).expect(404);
    await api().put(`/api/v1/me/favorites/${id}`).set(auth(token)).expect(200);
    await api().patch(`/api/v1/me/favorites/${id}`).set(auth(token)).send({ icon: 'foguete' }).expect(422);
    await api().patch(`/api/v1/me/favorites/${id}`).set(auth(token)).send({ color: 'red' }).expect(422);
    await api().patch(`/api/v1/me/favorites/${id}`).set(auth(token)).send({ color: '#12345' }).expect(422);
    await api().patch('/api/v1/me/favorites/abc').set(auth(token)).send({ icon: 'work' }).expect(422);
  });

  it('favorita de linha arquivada continua na lista como desativada', async () => {
    const { token } = await registerAndLogin(ctx);
    const id = await lineId(ctx, '232');
    await api().put(`/api/v1/me/favorites/${id}`).set(auth(token)).expect(200);
    await api().patch(`/api/v1/me/favorites/${id}`).set(auth(token)).send({ icon: 'heart' }).expect(200);
    await ctx.deps.db.query('UPDATE lines SET archived_at = now() WHERE id = $1', [id]);
    ctx.app.cache.invalidate();
    const list = await api().get('/api/v1/me/favorites').set(auth(token)).expect(200);
    expect(list.body.data).toEqual([expect.objectContaining({ id, archived: true, status: 'inactive', favoriteIcon: 'heart' })]);
    // e não pode ser favoritada de novo por outra pessoa
    const other = await registerAndLogin(ctx, { email: 'b@email.com' });
    await api().put(`/api/v1/me/favorites/${id}`).set(auth(other.token)).expect(409);
  });
});

describe('RF65 — lugares recentes e frequentes', () => {
  it('conta nova: listas vazias', async () => {
    const { token } = await registerAndLogin(ctx);
    const res = await api().get('/api/v1/me/places/suggestions').set(auth(token)).expect(200);
    expect(res.body.data).toEqual({ recent: [], frequent: [] });
  });

  it('agrupa origens e destinos das viagens; frequentes precisam de 2+ usos', async () => {
    const { token } = await registerAndLogin(ctx);
    const l = await stopsOf('175');
    const a = l.stops[0]!;
    const b = l.stops[11]!;
    const c = l.stops[6]!;
    for (let i = 0; i < 2; i++) {
      await api().post('/api/v1/me/trips').set(auth(token)).send({ lineId: l.id, originStopId: a.id, destStopId: b.id }).expect(201);
    }
    ctx.now.value = new Date(FIXED_NOW.getTime() + 60_000);
    await api().post('/api/v1/me/trips').set(auth(token)).send({ lineId: l.id, originStopId: a.id, destStopId: c.id }).expect(201);
    // viagem antiga, em outro horário do dia (pesa menos)
    await ctx.deps.db.query("UPDATE trips SET created_at = created_at - interval '5 days 6 hours' WHERE dest_stop_id = $1", [c.id]);

    const res = await api().get('/api/v1/me/places/suggestions').set(auth(token)).expect(200);
    const { recent, frequent } = res.body.data;
    expect(recent.map((p: { stopId: number }) => p.stopId)).toEqual(expect.arrayContaining([a.id, b.id, c.id]));
    expect(recent[0]).toEqual({
      stopId: expect.any(Number),
      name: expect.any(String),
      lat: expect.any(Number),
      lng: expect.any(Number),
      count: expect.any(Number),
      lastUsedAt: expect.any(String),
    });
    const freqIds = frequent.map((p: { stopId: number }) => p.stopId);
    expect(freqIds).toContain(a.id);
    expect(freqIds).toContain(b.id);
    expect(freqIds).not.toContain(c.id);
    expect(frequent.find((p: { stopId: number }) => p.stopId === a.id).count).toBe(3);
  });

  it('ignora paradas que não existem mais na rede', async () => {
    const { token, id } = await registerAndLogin(ctx);
    await ctx.deps.db.query(
      `INSERT INTO trips (user_id, kind, line_code, origin_stop_id, dest_stop_id, origin_label, dest_label, duration_min, distance_m, legs, created_at)
       VALUES ($1, 'completed', 'X', NULL, NULL, 'a', 'b', 10, 1000, '[]', now())`,
      [id],
    );
    const res = await api().get('/api/v1/me/places/suggestions').set(auth(token)).expect(200);
    expect(res.body.data).toEqual({ recent: [], frequent: [] });
  });
});

describe('RF61 — contato de emergência', () => {
  it('sem contato → null; cria, troca e apaga', async () => {
    const { token } = await registerAndLogin(ctx);
    expect((await api().get('/api/v1/me/emergency-contact').set(auth(token)).expect(200)).body.data).toBeNull();
    const put = await api()
      .put('/api/v1/me/emergency-contact')
      .set(auth(token))
      .send({ name: '  Ana   Souza ', phone: '+55 (12) 99999-0000' })
      .expect(200);
    expect(put.body.data).toEqual({ name: 'Ana Souza', phone: '+55 (12) 99999-0000', email: null });
    await api().put('/api/v1/me/emergency-contact').set(auth(token)).send({ name: 'Pedro', email: ' PEDRO@Email.com ' }).expect(200);
    const read = await api().get('/api/v1/me/emergency-contact').set(auth(token)).expect(200);
    expect(read.body.data).toEqual({ name: 'Pedro', phone: null, email: 'pedro@email.com' });
    await api().delete('/api/v1/me/emergency-contact').set(auth(token)).expect(204);
    expect((await api().get('/api/v1/me/emergency-contact').set(auth(token))).body.data).toBeNull();
  });

  it('exige telefone ou e-mail válidos e nome', async () => {
    const { token } = await registerAndLogin(ctx);
    const none = await api().put('/api/v1/me/emergency-contact').set(auth(token)).send({ name: 'Ana' }).expect(422);
    expect(none.body.error.details[0].field).toBe('phone');
    await api().put('/api/v1/me/emergency-contact').set(auth(token)).send({ name: 'Ana', phone: '12ab' }).expect(422);
    await api().put('/api/v1/me/emergency-contact').set(auth(token)).send({ name: 'Ana', email: 'nao-e-email' }).expect(422);
    await api().put('/api/v1/me/emergency-contact').set(auth(token)).send({ name: '', phone: '12999990000' }).expect(422);
    await api().put('/api/v1/me/emergency-contact').set(auth(token)).send({ name: 'Ana', phone: '', email: '' }).expect(422);
  });

  it('cada pessoa vê só o próprio contato', async () => {
    const a = await registerAndLogin(ctx);
    const b = await registerAndLogin(ctx, { email: 'b@email.com' });
    await api().put('/api/v1/me/emergency-contact').set(auth(a.token)).send({ name: 'Ana', phone: '12999990000' }).expect(200);
    expect((await api().get('/api/v1/me/emergency-contact').set(auth(b.token))).body.data).toBeNull();
  });
});
