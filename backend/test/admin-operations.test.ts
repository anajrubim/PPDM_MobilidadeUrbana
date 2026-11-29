import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminLogin, auditRows, expectNoSecrets, userLogin, type AdminSession } from './admin-helpers.js';
import { auth, FIXED_NOW, lineId, useTestApp } from './helpers.js';

const ctx = useTestApp({ withNetwork: true });
const api = () => request(ctx.app);
let admin: AdminSession;
const A = () => auth(admin.token);
const at = (minutes: number) => new Date(FIXED_NOW.getTime() + minutes * 60_000).toISOString();

beforeEach(async () => {
  admin = await adminLogin(ctx);
});

async function waitFor<T>(fn: () => T | undefined | null | false | Promise<T | undefined | null | false>, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('tempo esgotado esperando condição');
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('US38 — manutenções', () => {
  const body = async (overrides: Record<string, unknown> = {}) => ({
    lineId: await lineId(ctx, '175'),
    title: 'Obras na Av. Central',
    message: 'A linha não circula durante as obras de recapeamento.',
    startsAt: at(-60),
    endsAt: at(120),
    ...overrides,
  });

  it('manutenção ativa tira a linha de operação em /lines, aparece nos avisos e no painel', async () => {
    const id175 = await lineId(ctx, '175');
    const res = await api()
      .post('/api/v1/admin/maintenance')
      .set(A())
      .send(await body())
      .expect(201);
    expect(res.body.data).toEqual({ id: expect.any(Number), warnings: [] });

    const lines = await api().get('/api/v1/lines').expect(200);
    const l = lines.body.data.find((x: { id: number }) => x.id === id175);
    expect(l).toMatchObject({ inMaintenance: true, operating: false });
    expect(lines.body.data.find((x: { code: string }) => x.code === '232').inMaintenance).toBe(false);

    const alerts = await api().get('/api/v1/service-alerts').expect(200);
    expect(alerts.body.data).toEqual([
      expect.objectContaining({ title: 'Obras na Av. Central', line: expect.objectContaining({ id: id175 }) }),
    ]);

    const list = await api().get('/api/v1/admin/maintenance').set(A()).expect(200);
    expect(list.body.data[0]).toMatchObject({ state: 'active', author: 'Ana Gestora', line: { code: '175' } });
    const ov = await api().get('/api/v1/admin/overview').set(A()).expect(200);
    expect(ov.body.data.upcomingMaintenance).toBe(1);

    const logs = await auditRows(ctx, 'admin.maintenance.created');
    expect(logs[0]).toMatchObject({ entity: 'service_alert', entity_id: String(res.body.data.id), details: { lineId: id175 } });
    expectNoSecrets(logs);
  });

  it('filtra por estado (programada, ativa, encerrada)', async () => {
    await api()
      .post('/api/v1/admin/maintenance')
      .set(A())
      .send(await body())
      .expect(201);
    await api()
      .post('/api/v1/admin/maintenance')
      .set(A())
      .send(await body({ lineId: await lineId(ctx, '232'), startsAt: at(600), endsAt: at(700) }))
      .expect(201);
    await api()
      .post('/api/v1/admin/maintenance')
      .set(A())
      .send(await body({ lineId: await lineId(ctx, '08'), startsAt: at(-600), endsAt: at(-500) }))
      .expect(201);
    const states = async (s: string) =>
      (await api().get(`/api/v1/admin/maintenance?state=${s}`).set(A()).expect(200)).body.data.map(
        (m: { line: { code: string } }) => m.line.code,
      );
    expect(await states('active')).toEqual(['175']);
    expect(await states('upcoming')).toEqual(['232']);
    expect(await states('ended')).toEqual(['08']);
    expect(await states('all')).toHaveLength(3);
    await api().get('/api/v1/admin/maintenance?state=talvez').set(A()).expect(422);
  });

  it('avisa quando sobrepõe outra manutenção da mesma linha (sem bloquear)', async () => {
    const first = await api()
      .post('/api/v1/admin/maintenance')
      .set(A())
      .send(await body())
      .expect(201);
    const second = await api()
      .post('/api/v1/admin/maintenance')
      .set(A())
      .send(await body({ startsAt: at(60), endsAt: at(240) }))
      .expect(201);
    expect(second.body.data.warnings[0]).toContain(String(first.body.data.id));
  });

  it.each([
    ['fim antes do início', { startsAt: at(60), endsAt: at(30) }, 'endsAt'],
    ['título vazio', { title: '   ' }, 'title'],
    ['HTML na mensagem', { message: '<script>alert(1)</script>' }, 'message'],
    ['data sem fuso', { startsAt: '2026-09-21T10:00:00' }, 'startsAt'],
    ['linha inválida', { lineId: 'abc' }, 'lineId'],
  ])('valida manutenção: %s → 422', async (_l, patch, field) => {
    const res = await api()
      .post('/api/v1/admin/maintenance')
      .set(A())
      .send(await body(patch))
      .expect(422);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
  });

  it('linha inexistente → 404', async () => {
    await api()
      .post('/api/v1/admin/maintenance')
      .set(A())
      .send(await body({ lineId: 999999 }))
      .expect(404);
  });

  it('edita e exclui manutenção; a linha volta a operar; 404 para inexistentes', async () => {
    const id175 = await lineId(ctx, '175');
    const { id } = (
      await api()
        .post('/api/v1/admin/maintenance')
        .set(A())
        .send(await body())
        .expect(201)
    ).body.data;
    // Move para o futuro: deixa de estar ativa agora
    const upd = await api()
      .put(`/api/v1/admin/maintenance/${id}`)
      .set(A())
      .send(await body({ startsAt: at(300), endsAt: at(400), title: 'Obras adiadas' }))
      .expect(200);
    expect(upd.body.data).toEqual({ id, warnings: [] });
    let l = (await api().get('/api/v1/lines').expect(200)).body.data.find((x: { id: number }) => x.id === id175);
    expect(l.inMaintenance).toBe(false);
    const list = await api().get('/api/v1/admin/maintenance').set(A()).expect(200);
    expect(list.body.data[0]).toMatchObject({ title: 'Obras adiadas', state: 'upcoming' });

    await api()
      .put(`/api/v1/admin/maintenance/${id}`)
      .set(A())
      .send(await body())
      .expect(200);
    l = (await api().get('/api/v1/lines').expect(200)).body.data.find((x: { id: number }) => x.id === id175);
    expect(l.inMaintenance).toBe(true);

    await api().delete(`/api/v1/admin/maintenance/${id}`).set(A()).expect(204);
    l = (await api().get('/api/v1/lines').expect(200)).body.data.find((x: { id: number }) => x.id === id175);
    expect(l.inMaintenance).toBe(false);

    await api()
      .put('/api/v1/admin/maintenance/999999')
      .set(A())
      .send(await body())
      .expect(404);
    await api().delete(`/api/v1/admin/maintenance/${id}`).set(A()).expect(404);
    const actions = (await auditRows(ctx, 'admin.maintenance.')).map((r) => r.action);
    expect(actions).toEqual([
      'admin.maintenance.deleted',
      'admin.maintenance.updated',
      'admin.maintenance.updated',
      'admin.maintenance.created',
    ]);
  });
});

describe('US37 — comunicados em massa', () => {
  async function audience() {
    const a = await userLogin(ctx, 'a@email.com');
    const b = await userLogin(ctx, 'b@email.com');
    const c = await userLogin(ctx, 'c@email.com');
    const id175 = await lineId(ctx, '175');
    for (const u of [a, b, c]) await api().put(`/api/v1/me/favorites/${id175}`).set(auth(u.token)).expect(200);
    // c não quer avisos de serviço
    await ctx.deps.db.query('UPDATE users SET notify_service_alerts = false WHERE id = $1', [c.id]);
    return { a, b, c, id175 };
  }

  it('prévia conta destinatários: todos os usuários (sem admins) ou favoritos da linha que aceitam avisos', async () => {
    const { id175 } = await audience();
    const all = await api().post('/api/v1/admin/announcements/preview').set(A()).send({ audience: 'all' }).expect(200);
    expect(all.body.data.recipients).toBe(3);
    const fav = await api()
      .post('/api/v1/admin/announcements/preview')
      .set(A())
      .send({ audience: 'line_favorites', lineId: id175 })
      .expect(200);
    expect(fav.body.data.recipients).toBe(2);
    const none = await api()
      .post('/api/v1/admin/announcements/preview')
      .set(A())
      .send({ audience: 'line_favorites', lineId: await lineId(ctx, '232') })
      .expect(200);
    expect(none.body.data.recipients).toBe(0);
  });

  it('prévia valida público e linha', async () => {
    const r = await api().post('/api/v1/admin/announcements/preview').set(A()).send({ audience: 'line_favorites' }).expect(422);
    expect(r.body.error.details[0].field).toBe('lineId');
    await api().post('/api/v1/admin/announcements/preview').set(A()).send({ audience: 'todos' }).expect(422);
  });

  it('envia para todos: cria notificações, dispara push e grava auditoria com o total', async () => {
    const { a } = await audience();
    await ctx.deps.db.query("INSERT INTO push_devices (token, user_id, platform) VALUES ('ExponentPushToken[aaaaaaaa]', $1, 'android')", [
      a.id,
    ]);
    const preview = (await api().post('/api/v1/admin/announcements/preview').set(A()).send({ audience: 'all' }).expect(200)).body.data
      .recipients;
    const res = await api()
      .post('/api/v1/admin/announcements')
      .set(A())
      .send({ title: 'Nova tarifa', message: 'A partir de segunda a tarifa muda.', audience: 'all' })
      .expect(201);
    expect(res.body.data.recipients).toBe(preview);
    const { rows } = await ctx.deps.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM notifications WHERE title = 'Nova tarifa' AND type = 'system'",
    );
    expect(rows[0]!.n).toBe(3);
    const notes = (await api().get('/api/v1/me/notifications').set(auth(a.token)).expect(200)).body.data.items;
    expect(notes[0]).toMatchObject({ title: 'Nova tarifa', body: 'A partir de segunda a tarifa muda.' });
    const sent = await waitFor(() => ctx.pushes.find((p) => p.msg.title === 'Nova tarifa'));
    expect(sent.tokens).toEqual(['ExponentPushToken[aaaaaaaa]']);

    const list = await api().get('/api/v1/admin/announcements').set(A()).expect(200);
    expect(list.body.data[0]).toMatchObject({ title: 'Nova tarifa', audience: 'all', line: null, recipients: 3, author: 'Ana Gestora' });
    const logs = await auditRows(ctx, 'admin.announcement.sent');
    expect(logs[0]!.details).toMatchObject({ audience: 'all', recipients: 3 });
    expectNoSecrets(logs);
  });

  it('envia para favoritos de uma linha (respeita preferência de avisos)', async () => {
    const { a, b, c, id175 } = await audience();
    const res = await api()
      .post('/api/v1/admin/announcements')
      .set(A())
      .send({ title: 'Mudança na 175', message: 'Novo ponto final.', audience: 'line_favorites', lineId: id175 })
      .expect(201);
    expect(res.body.data.recipients).toBe(2);
    const { rows } = await ctx.deps.db.query<{ user_id: string }>("SELECT user_id FROM notifications WHERE title = 'Mudança na 175'");
    expect(rows.map((r) => r.user_id).sort()).toEqual([a.id, b.id].sort());
    expect(rows.map((r) => r.user_id)).not.toContain(c.id);
    const list = await api().get('/api/v1/admin/announcements').set(A()).expect(200);
    expect(list.body.data[0].line).toMatchObject({ id: id175, code: '175' });
  });

  it('valida comunicado: título, HTML, linha inexistente', async () => {
    await api().post('/api/v1/admin/announcements').set(A()).send({ title: '', message: 'x y z', audience: 'all' }).expect(422);
    await api().post('/api/v1/admin/announcements').set(A()).send({ title: 'Oi', message: '<b>negrito</b>', audience: 'all' }).expect(422);
    await api().post('/api/v1/admin/announcements').set(A()).send({ title: 'Oi', message: 'Olá', audience: 'line_favorites' }).expect(422);
    await api()
      .post('/api/v1/admin/announcements')
      .set(A())
      .send({ title: 'Oi', message: 'Olá', audience: 'line_favorites', lineId: 999999 })
      .expect(404);
    expect((await api().get('/api/v1/admin/announcements').set(A()).expect(200)).body.data).toEqual([]);
  });
});

describe('US41 — zonas tarifárias', () => {
  it('cria, lista (com quantidade de paradas), edita e audita', async () => {
    expect((await api().get('/api/v1/admin/fares').set(A()).expect(200)).body.data).toEqual([]);
    const a = await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'Centro', fareCents: 500 }).expect(201);
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'B', name: 'Bairros', fareCents: 450 }).expect(201);
    await ctx.deps.db.query("UPDATE stops SET zone_id = $1 WHERE code IN ('P001', 'P002')", [a.body.data.id]);
    const list = await api().get('/api/v1/admin/fares').set(A()).expect(200);
    // Ordenado pela tarifa
    expect(list.body.data).toEqual([
      expect.objectContaining({ code: 'B', fareCents: 450, stopsCount: 0 }),
      expect.objectContaining({ code: 'A', name: 'Centro', fareCents: 500, stopsCount: 2 }),
    ]);
    await api()
      .put(`/api/v1/admin/fares/${a.body.data.id}`)
      .set(A())
      .send({ code: 'A', name: 'Centro expandido', fareCents: 550 })
      .expect(200);
    const after = await api().get('/api/v1/admin/fares').set(A()).expect(200);
    expect(after.body.data[1]).toMatchObject({ name: 'Centro expandido', fareCents: 550 });
    const logs = await auditRows(ctx, 'admin.fare_zone.');
    expect(logs.map((l) => l.action)).toEqual(['admin.fare_zone.updated', 'admin.fare_zone.created', 'admin.fare_zone.created']);
    expect(logs[0]!.details).toMatchObject({ name: 'Centro expandido', fareCents: 550 });
    expectNoSecrets(logs);
  });

  it('valida tarifa e código; código repetido → 409; inexistente → 404', async () => {
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'Centro', fareCents: 0 }).expect(422);
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A A', name: 'Centro', fareCents: 100 }).expect(422);
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'C', fareCents: 100 }).expect(422);
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'Centro', fareCents: 4.5 }).expect(422);
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'Centro', fareCents: 500 }).expect(201);
    const b = await api().post('/api/v1/admin/fares').set(A()).send({ code: 'B', name: 'Bairros', fareCents: 450 }).expect(201);
    const dup = await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'Outra', fareCents: 300 }).expect(409);
    expect(dup.body.error.code).toBe('zone_code_taken');
    const dupPut = await api()
      .put(`/api/v1/admin/fares/${b.body.data.id}`)
      .set(A())
      .send({ code: 'A', name: 'Bairros', fareCents: 450 })
      .expect(409);
    expect(dupPut.body.error.code).toBe('zone_code_taken');
    await api().put('/api/v1/admin/fares/999999').set(A()).send({ code: 'Z', name: 'Zona', fareCents: 100 }).expect(404);
  });
});
