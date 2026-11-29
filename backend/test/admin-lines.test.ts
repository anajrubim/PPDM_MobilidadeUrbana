import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminLogin, auditRows, expectNoSecrets, userLogin, type AdminSession } from './admin-helpers.js';
import { auth, lineId, useTestApp, type TestContext } from './helpers.js';

const ctx = useTestApp({ withNetwork: true });
const api = () => request(ctx.app);
let admin: AdminSession;
const A = () => auth(admin.token);

beforeEach(async () => {
  admin = await adminLogin(ctx);
});

async function stopId(c: TestContext, code: string): Promise<number> {
  const { rows } = await c.deps.db.query<{ id: number }>('SELECT id FROM stops WHERE code = $1', [code]);
  return rows[0]!.id;
}

async function newLineBody(overrides: Record<string, unknown> = {}) {
  return {
    code: '901',
    name: 'Praça Nova - Terminal',
    origin: 'Praça Nova',
    destination: 'Terminal Central',
    serviceType: 'normal',
    color: '#2e86c1',
    headwayMin: 20,
    firstDeparture: '05:30',
    lastDeparture: '22:30',
    stops: [
      { stopId: await stopId(ctx, 'P001'), offsetMin: 0 },
      { stopId: await stopId(ctx, 'P002'), offsetMin: 5 },
      { stopId: await stopId(ctx, 'P003'), offsetMin: 9 },
    ],
    ...overrides,
  };
}

const networkVersion = async () => Number((await api().get('/api/v1/lines').expect(200)).headers['x-network-version']);

async function waitFor<T>(fn: () => Promise<T | undefined | null | false>, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('tempo esgotado esperando condição');
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('US33 — listagem e detalhe de linhas (admin)', () => {
  it('lista todas as linhas não arquivadas em ordem numérica, com contagem de paradas', async () => {
    const res = await api().get('/api/v1/admin/lines').set(A()).expect(200);
    expect(res.body.meta.total).toBe(10);
    const codes = res.body.data.map((l: { code: string }) => l.code);
    expect(codes.indexOf('08')).toBeLessThan(codes.indexOf('175'));
    expect(res.body.data[0]).toMatchObject({ stopsCount: expect.any(Number), archivedAt: null, updatedAt: expect.any(String) });
  });

  it('filtra por texto, status e tipo de serviço', async () => {
    const q = await api().get('/api/v1/admin/lines?q=175').set(A()).expect(200);
    expect(q.body.data.map((l: { code: string }) => l.code).sort()).toEqual(['175', '175B', '175E']);
    const inactive = await api().get('/api/v1/admin/lines?status=inactive').set(A()).expect(200);
    expect(inactive.body.data.map((l: { code: string }) => l.code)).toEqual(['014']);
    const noturno = await api().get('/api/v1/admin/lines?serviceType=noturno').set(A()).expect(200);
    expect(noturno.body.data.map((l: { code: string }) => l.code)).toEqual(['N10']);
    const archived = await api().get('/api/v1/admin/lines?archived=true').set(A()).expect(200);
    expect(archived.body.data).toEqual([]);
  });

  it('recusa filtros inválidos com 422', async () => {
    await api().get('/api/v1/admin/lines?status=quebrada').set(A()).expect(422);
    await api().get('/api/v1/admin/lines?serviceType=onibus').set(A()).expect(422);
    await api().get('/api/v1/admin/lines?archived=talvez').set(A()).expect(422);
  });

  it('detalhe traz trajeto e paradas em ordem; 404 e 422 para ids inexistentes ou inválidos', async () => {
    const id = await lineId(ctx, '175');
    const res = await api().get(`/api/v1/admin/lines/${id}`).set(A()).expect(200);
    expect(res.body.data).toMatchObject({ id, code: '175', shape: expect.any(Array) });
    expect(res.body.data.stops.length).toBe(res.body.data.stopsCount);
    expect(res.body.data.stops[0]).toMatchObject({ offsetMin: 0, code: expect.any(String), lat: expect.any(Number) });
    await api().get('/api/v1/admin/lines/999999').set(A()).expect(404);
    await api().get('/api/v1/admin/lines/abc').set(A()).expect(422);
    await api().get('/api/v1/admin/lines/99999999999').set(A()).expect(422);
  });
});

describe('US33 — criar e editar linhas', () => {
  it('cria a linha, que aparece para o app, sobe a versão da rede e vai para a auditoria', async () => {
    const v0 = await networkVersion();
    const body = await newLineBody();
    const res = await api().post('/api/v1/admin/lines').set(A()).send(body).expect(201);
    const id = res.body.data.id;
    expect(await networkVersion()).toBeGreaterThan(v0);

    const detail = await api().get(`/api/v1/admin/lines/${id}`).set(A()).expect(200);
    expect(detail.body.data).toMatchObject({ code: '901', color: '#2E86C1', status: 'active', stopsCount: 3 });
    // Sem traçado: usa as posições das paradas
    expect(detail.body.data.shape).toHaveLength(3);
    const pub = await api().get('/api/v1/lines?q=901').expect(200);
    expect(pub.body.data.map((l: { id: number }) => l.id)).toContain(id);

    const logs = await auditRows(ctx, 'admin.line.created');
    expect(logs[0]).toMatchObject({ entity: 'line', entity_id: String(id), actor_id: admin.id, details: { stops: 3 } });
    expectNoSecrets(logs);
  });

  it('aceita traçado próprio', async () => {
    const shape = [
      [-23.18, -45.88],
      [-23.181, -45.881],
      [-23.182, -45.882],
      [-23.183, -45.883],
    ];
    const res = await api()
      .post('/api/v1/admin/lines')
      .set(A())
      .send(await newLineBody({ shape }))
      .expect(201);
    const detail = await api().get(`/api/v1/admin/lines/${res.body.data.id}`).set(A()).expect(200);
    expect(detail.body.data.shape).toEqual(shape);
  });

  it.each([
    ['sem número', { code: '' }, 'code'],
    ['número com símbolo', { code: '9#1' }, 'code'],
    ['tipo de serviço desconhecido', { serviceType: 'turbo' }, 'serviceType'],
    ['cor fora do padrão', { color: 'azul' }, 'color'],
    ['intervalo de 1 min', { headwayMin: 1 }, 'headwayMin'],
    ['horário inválido', { firstDeparture: '25:00' }, 'firstDeparture'],
    ['última saída antes da primeira', { firstDeparture: '22:00', lastDeparture: '05:00' }, 'lastDeparture'],
    ['status desconhecido', { status: 'pausada' }, 'status'],
  ])('valida a linha: %s → 422', async (_label, patch, field) => {
    const res = await api()
      .post('/api/v1/admin/lines')
      .set(A())
      .send(await newLineBody(patch))
      .expect(422);
    expect(res.body.error.code).toBe('validation_error');
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
  });

  it('valida o trajeto: mínimo de 2 paradas, começa em 0, minutos crescentes e sem parada repetida em seguida', async () => {
    const [p1, p2] = [await stopId(ctx, 'P001'), await stopId(ctx, 'P002')];
    const cases: [unknown[], string][] = [
      [[{ stopId: p1, offsetMin: 0 }], 'stops'],
      [
        [
          { stopId: p1, offsetMin: 3 },
          { stopId: p2, offsetMin: 5 },
        ],
        'stops.0.offsetMin',
      ],
      [
        [
          { stopId: p1, offsetMin: 0 },
          { stopId: p2, offsetMin: 5 },
          { stopId: p1, offsetMin: 4 },
        ],
        'stops.2.offsetMin',
      ],
      [
        [
          { stopId: p1, offsetMin: 0 },
          { stopId: p1, offsetMin: 5 },
        ],
        'stops.1.stopId',
      ],
    ];
    for (const [stops, field] of cases) {
      const res = await api()
        .post('/api/v1/admin/lines')
        .set(A())
        .send(await newLineBody({ stops }))
        .expect(422);
      expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
    }
  });

  it('parada inexistente → 400 e nada é gravado', async () => {
    const res = await api()
      .post('/api/v1/admin/lines')
      .set(A())
      .send(
        await newLineBody({
          stops: [
            { stopId: await stopId(ctx, 'P001'), offsetMin: 0 },
            { stopId: 999999, offsetMin: 4 },
          ],
        }),
      )
      .expect(400);
    expect(res.body.error.message).toContain('999999');
    const { rows } = await ctx.deps.db.query("SELECT 1 FROM lines WHERE code = '901'");
    expect(rows).toHaveLength(0);
  });

  it('número repetido → 409 line_code_taken', async () => {
    const res = await api()
      .post('/api/v1/admin/lines')
      .set(A())
      .send(await newLineBody({ code: '175' }))
      .expect(409);
    expect(res.body.error.code).toBe('line_code_taken');
  });

  it('edita linha (dados e trajeto) e grava auditoria', async () => {
    const id = await lineId(ctx, '232');
    const v0 = await networkVersion();
    const body = await newLineBody({ code: '232', name: 'Novo nome da 232', status: 'inactive' });
    await api().put(`/api/v1/admin/lines/${id}`).set(A()).send(body).expect(200);
    expect(await networkVersion()).toBeGreaterThan(v0);
    const detail = await api().get(`/api/v1/admin/lines/${id}`).set(A()).expect(200);
    expect(detail.body.data).toMatchObject({ name: 'Novo nome da 232', status: 'inactive', stopsCount: 3 });
    const logs = await auditRows(ctx, 'admin.line.updated');
    expect(logs[0]).toMatchObject({ entity_id: String(id), details: { status: 'inactive', stops: 3 } });
  });

  it('editar: 404 se não existe, 409 se usar o número de outra linha, 422 com corpo inválido', async () => {
    await api()
      .put('/api/v1/admin/lines/999999')
      .set(A())
      .send(await newLineBody())
      .expect(404);
    const id = await lineId(ctx, '232');
    const dup = await api()
      .put(`/api/v1/admin/lines/${id}`)
      .set(A())
      .send(await newLineBody({ code: '175' }))
      .expect(409);
    expect(dup.body.error.code).toBe('line_code_taken');
    await api().put(`/api/v1/admin/lines/${id}`).set(A()).send({ name: 'só nome' }).expect(422);
  });

  it('RF75 — linha nova avisa quem tem favorita com parada perto', async () => {
    const u = await userLogin(ctx);
    await api()
      .put(`/api/v1/me/favorites/${await lineId(ctx, '175')}`)
      .set(auth(u.token))
      .expect(200);
    const detail175 = await api()
      .get(`/api/v1/admin/lines/${await lineId(ctx, '175')}`)
      .set(A())
      .expect(200);
    const stops = detail175.body.data.stops.slice(0, 2).map((s: { stopId: number }, i: number) => ({ stopId: s.stopId, offsetMin: i * 4 }));
    await api()
      .post('/api/v1/admin/lines')
      .set(A())
      .send(await newLineBody({ stops }))
      .expect(201);
    const note = await waitFor(async () => {
      const { rows } = await ctx.deps.db.query<{ title: string }>('SELECT title FROM notifications WHERE user_id = $1', [u.id]);
      return rows.find((r) => r.title.includes('Nova linha 901'));
    });
    expect(note.title).toBe('Nova linha 901 na sua região');
  });
});

describe('US33 — impacto, exclusão e arquivamento', () => {
  async function addDependencies(id: number) {
    const u = await userLogin(ctx);
    await api().put(`/api/v1/me/favorites/${id}`).set(auth(u.token)).expect(200);
    await api().put(`/api/v1/lines/${id}/rating`).set(auth(u.token)).send({ score: 4 }).expect(201);
    await api().post('/api/v1/reports').set(auth(u.token)).send({ lineId: id, category: 'delay' }).expect(201);
    const { rows } = await ctx.deps.db.query<{ stop_id: number }>(
      'SELECT stop_id FROM line_stops WHERE line_id = $1 ORDER BY seq LIMIT 1',
      [id],
    );
    await ctx.deps.db.query('INSERT INTO proximity_alerts (user_id, line_id, stop_id, minutes_before) VALUES ($1, $2, $3, 5)', [
      u.id,
      id,
      rows[0]!.stop_id,
    ]);
    return u;
  }

  it('impacto conta favoritas, avaliações, denúncias e alertas e sugere arquivar', async () => {
    const id = await lineId(ctx, '175');
    await addDependencies(id);
    const res = await api().get(`/api/v1/admin/lines/${id}/impact`).set(A()).expect(200);
    expect(res.body.data).toEqual({ favorites: 1, trips: 0, ratings: 1, reports: 1, proximity: 1, alerts: 0, total: 4, action: 'archive' });
  });

  it('linha sem vínculos: impacto zero, exclusão física e auditoria line.deleted', async () => {
    const id = (
      await api()
        .post('/api/v1/admin/lines')
        .set(A())
        .send(await newLineBody())
        .expect(201)
    ).body.data.id;
    const imp = await api().get(`/api/v1/admin/lines/${id}/impact`).set(A()).expect(200);
    expect(imp.body.data).toMatchObject({ total: 0, action: 'delete' });
    const v0 = await networkVersion();
    const del = await api().delete(`/api/v1/admin/lines/${id}`).set(A()).expect(200);
    expect(del.body.data.result).toBe('deleted');
    expect(await networkVersion()).toBeGreaterThan(v0);
    await api().get(`/api/v1/admin/lines/${id}`).set(A()).expect(404);
    const logs = await auditRows(ctx, 'admin.line.deleted');
    expect(logs[0]).toMatchObject({ entity_id: String(id), details: { impact: { total: 0 } } });
  });

  it('linha com vínculos é arquivada: some do app, favorita preservada, alertas desligados e donos avisados', async () => {
    const id = await lineId(ctx, '175');
    const u = await addDependencies(id);
    const del = await api().delete(`/api/v1/admin/lines/${id}`).set(A()).expect(200);
    expect(del.body.data).toMatchObject({ result: 'archived', impact: { favorites: 1, total: 4 } });

    const pub = await api().get('/api/v1/lines').expect(200);
    expect(pub.body.data.map((l: { id: number }) => l.id)).not.toContain(id);
    const favs = await api().get('/api/v1/me/favorites').set(auth(u.token)).expect(200);
    expect(favs.body.data).toEqual([expect.objectContaining({ id, archived: true, status: 'inactive' })]);
    const { rows: fav } = await ctx.deps.db.query('SELECT 1 FROM favorites WHERE line_id = $1', [id]);
    expect(fav).toHaveLength(1);
    const { rows: alerts } = await ctx.deps.db.query<{ active: boolean }>('SELECT active FROM proximity_alerts WHERE line_id = $1', [id]);
    expect(alerts).toEqual([{ active: false }]);
    const { rows: notes } = await ctx.deps.db.query<{ title: string }>('SELECT title FROM notifications WHERE user_id = $1', [u.id]);
    expect(notes.map((n) => n.title)).toContain('Linha 175 desativada');

    const archived = await api().get('/api/v1/admin/lines?archived=true').set(A()).expect(200);
    expect(archived.body.data).toEqual([expect.objectContaining({ id, status: 'inactive', archivedAt: expect.any(String) })]);
    const logs = await auditRows(ctx, 'admin.line.archived');
    expect(logs[0]).toMatchObject({ entity_id: String(id) });
    expectNoSecrets(logs);
  });

  it('arquivar de novo → 409; editar arquivada → 404; inexistente → 404', async () => {
    const id = await lineId(ctx, '175');
    await addDependencies(id);
    await api().delete(`/api/v1/admin/lines/${id}`).set(A()).expect(200);
    const again = await api().delete(`/api/v1/admin/lines/${id}`).set(A()).expect(409);
    expect(again.body.error.code).toBe('already_archived');
    await api()
      .put(`/api/v1/admin/lines/${id}`)
      .set(A())
      .send(await newLineBody({ code: '175' }))
      .expect(404);
    await api().delete('/api/v1/admin/lines/999999').set(A()).expect(404);
    await api().get('/api/v1/admin/lines/999999/impact').set(A()).expect(404);
  });
});

describe('US33 — paradas', () => {
  it('lista paradas com quantas linhas passam e filtra por texto', async () => {
    const all = await api().get('/api/v1/admin/stops').set(A()).expect(200);
    expect(all.body.meta.total).toBeGreaterThan(10);
    expect(all.body.data[0]).toMatchObject({ code: 'P001', linesCount: expect.any(Number), zoneId: null });
    const f = await api().get('/api/v1/admin/stops?q=p001').set(A()).expect(200);
    expect(f.body.data.map((s: { code: string }) => s.code)).toEqual(['P001']);
  });

  it('cria, edita e exclui parada sem uso, com auditoria e nova versão da rede', async () => {
    const v0 = await networkVersion();
    const created = await api()
      .post('/api/v1/admin/stops')
      .set(A())
      .send({ code: 'P900', name: 'Praça Nova', lat: -23.189, lng: -45.887 })
      .expect(201);
    const id = created.body.data.id;
    expect(await networkVersion()).toBeGreaterThan(v0);
    await api()
      .put(`/api/v1/admin/stops/${id}`)
      .set(A())
      .send({ code: 'P900', name: 'Praça Nova (reformada)', lat: -23.19, lng: -45.888 })
      .expect(200);
    const list = await api().get('/api/v1/admin/stops?q=P900').set(A()).expect(200);
    expect(list.body.data[0]).toMatchObject({ name: 'Praça Nova (reformada)', linesCount: 0 });
    await api().delete(`/api/v1/admin/stops/${id}`).set(A()).expect(204);
    const logs = await auditRows(ctx, 'admin.stop.');
    expect(logs.map((l) => l.action)).toEqual(['admin.stop.deleted', 'admin.stop.updated', 'admin.stop.created']);
    expectNoSecrets(logs);
  });

  it('valida coordenadas e código; zona inexistente → 400; código repetido → 409', async () => {
    await api().post('/api/v1/admin/stops').set(A()).send({ code: 'P901', name: 'X', lat: -23, lng: -45 }).expect(422);
    await api().post('/api/v1/admin/stops').set(A()).send({ code: 'P901', name: 'Ponto', lat: -91, lng: -45 }).expect(422);
    await api().post('/api/v1/admin/stops').set(A()).send({ code: 'P 901', name: 'Ponto', lat: -23, lng: -45 }).expect(422);
    const zone = await api()
      .post('/api/v1/admin/stops')
      .set(A())
      .send({ code: 'P901', name: 'Ponto', lat: -23, lng: -45, zoneId: 9999 })
      .expect(400);
    expect(zone.body.error.message).toContain('Zona');
    const dup = await api().post('/api/v1/admin/stops').set(A()).send({ code: 'P001', name: 'Ponto', lat: -23, lng: -45 }).expect(409);
    expect(dup.body.error.code).toBe('stop_code_taken');
  });

  it('editar inexistente → 404; código de outra parada → 409', async () => {
    await api().put('/api/v1/admin/stops/999999').set(A()).send({ code: 'P950', name: 'Ponto', lat: -23, lng: -45 }).expect(404);
    const id = await stopId(ctx, 'P002');
    await api().put(`/api/v1/admin/stops/${id}`).set(A()).send({ code: 'P001', name: 'Ponto', lat: -23, lng: -45 }).expect(409);
  });

  it('parada usada por linha não pode ser excluída (409); inexistente → 404', async () => {
    const res = await api()
      .delete(`/api/v1/admin/stops/${await stopId(ctx, 'P001')}`)
      .set(A())
      .expect(409);
    expect(res.body.error.code).toBe('stop_in_use');
    await api().delete('/api/v1/admin/stops/999999').set(A()).expect(404);
  });

  it('associa parada a uma zona tarifária existente', async () => {
    const zone = await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'Centro', fareCents: 500 }).expect(201);
    const id = await stopId(ctx, 'P001');
    await api()
      .put(`/api/v1/admin/stops/${id}`)
      .set(A())
      .send({ code: 'P001', name: 'Terminal', lat: -23.18, lng: -45.88, zoneId: zone.body.data.id })
      .expect(200);
    const list = await api().get('/api/v1/admin/stops?q=P001').set(A()).expect(200);
    expect(list.body.data[0].zoneId).toBe(zone.body.data.id);
  });
});
