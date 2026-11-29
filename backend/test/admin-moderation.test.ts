import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminLogin, auditRows, expectNoSecrets, userLogin, type AdminSession } from './admin-helpers.js';
import { auth, FIXED_NOW, lineId, useTestApp } from './helpers.js';

const UPLOADS = mkdtempSync(path.join(tmpdir(), 'dmr-admin-mod-'));
const ctx = useTestApp({ withNetwork: true, env: { UPLOAD_DIR: UPLOADS } });
const api = () => request(ctx.app);
let admin: AdminSession;
const A = () => auth(admin.token);
const NO_ID = '00000000-0000-0000-0000-000000000000';

beforeEach(async () => {
  admin = await adminLogin(ctx);
});

const points = async (userId: string) =>
  (await ctx.deps.db.query<{ points: number }>('SELECT points FROM users WHERE id = $1', [userId])).rows[0]!.points;
const titles = async (userId: string) =>
  (
    await ctx.deps.db.query<{ title: string }>('SELECT title FROM notifications WHERE user_id = $1 ORDER BY created_at, id', [userId])
  ).rows.map((r) => r.title);
const stopIdOf = async (code: string) =>
  (await ctx.deps.db.query<{ id: number }>('SELECT id FROM stops WHERE code = $1', [code])).rows[0]!.id;

describe('C-06 — moderação de denúncias', () => {
  async function newReport(token: string, category = 'delay', code = '175') {
    return (
      await api()
        .post('/api/v1/reports')
        .set(auth(token))
        .send({ lineId: await lineId(ctx, code), category, description: 'Ônibus atrasou 40 min' })
        .expect(201)
    ).body.data;
  }

  it('lista denúncias com autor, protocolo, linha e apoios; filtra por status e categoria', async () => {
    const u = await userLogin(ctx);
    const other = await userLogin(ctx, 'outro@email.com');
    const r1 = await newReport(u.token);
    ctx.now.value = new Date(FIXED_NOW.getTime() + 60_000);
    await newReport(u.token, 'vehicle', '232');
    await api().put(`/api/v1/reports/${r1.id}/support`).set(auth(other.token)).expect(204);

    const all = await api().get('/api/v1/admin/moderation/reports').set(A()).expect(200);
    expect(all.body.data).toHaveLength(2);
    expect(all.body.data[1]).toMatchObject({
      id: r1.id,
      protocol: r1.protocol,
      line: { code: '175' },
      category: 'delay',
      status: 'received',
      statusLabel: 'Recebida',
      author: 'Carla Souza',
      people: 2,
    });
    const veh = await api().get('/api/v1/admin/moderation/reports?category=vehicle').set(A()).expect(200);
    expect(veh.body.data.map((r: { category: string }) => r.category)).toEqual(['vehicle']);
    const lim = await api().get('/api/v1/admin/moderation/reports?limit=1').set(A()).expect(200);
    expect(lim.body.data).toHaveLength(1);
    const before = await api()
      .get(`/api/v1/admin/moderation/reports?before=${encodeURIComponent(lim.body.data[0].createdAt)}`)
      .set(A())
      .expect(200);
    expect(before.body.data.map((r: { id: string }) => r.id)).toEqual([r1.id]);
    const resolved = await api().get('/api/v1/admin/moderation/reports?status=resolved').set(A()).expect(200);
    expect(resolved.body.data).toEqual([]);
  });

  it('valida filtros da lista', async () => {
    await api().get('/api/v1/admin/moderation/reports?status=aberta').set(A()).expect(422);
    await api().get('/api/v1/admin/moderation/reports?limit=0').set(A()).expect(422);
    await api().get('/api/v1/admin/moderation/reports?limit=500').set(A()).expect(422);
    await api().get('/api/v1/admin/moderation/reports?before=ontem').set(A()).expect(422);
  });

  it('mudar status notifica o autor; resolver credita pontos uma única vez', async () => {
    const u = await userLogin(ctx);
    const r = await newReport(u.token);
    const rev = await api().patch(`/api/v1/admin/moderation/reports/${r.id}`).set(A()).send({ status: 'in_review' }).expect(200);
    expect(rev.body.data).toEqual({ id: r.id, status: 'in_review', pointsAwarded: 0 });
    expect(await titles(u.id)).toContain('Denúncia em análise');

    const res = await api().patch(`/api/v1/admin/moderation/reports/${r.id}`).set(A()).send({ status: 'resolved' }).expect(200);
    expect(res.body.data.pointsAwarded).toBe(10);
    expect(await points(u.id)).toBe(10);
    expect(await titles(u.id)).toContain('Denúncia resolvida');
    const mine = await api().get('/api/v1/me/reports').set(auth(u.token)).expect(200);
    expect(mine.body.data[0].status).toBe('resolved');

    // Repetir o mesmo status: sem nova notificação nem pontos em dobro
    const n = (await titles(u.id)).length;
    const again = await api().patch(`/api/v1/admin/moderation/reports/${r.id}`).set(A()).send({ status: 'resolved' }).expect(200);
    expect(again.body.data.pointsAwarded).toBe(0);
    expect(await points(u.id)).toBe(10);
    expect((await titles(u.id)).length).toBe(n);

    const logs = await auditRows(ctx, 'admin.report.status_changed');
    expect(logs.map((l) => l.details)).toEqual([
      { from: 'resolved', to: 'resolved' },
      { from: 'in_review', to: 'resolved' },
      { from: 'received', to: 'in_review' },
    ]);
    expectNoSecrets(logs);
  });

  it('arquivar denúncia notifica sem pontos', async () => {
    const u = await userLogin(ctx);
    const r = await newReport(u.token);
    const res = await api().patch(`/api/v1/admin/moderation/reports/${r.id}`).set(A()).send({ status: 'dismissed' }).expect(200);
    expect(res.body.data.pointsAwarded).toBe(0);
    expect(await titles(u.id)).toContain('Denúncia arquivada');
  });

  it('id inválido → 422; inexistente → 404; status desconhecido → 422', async () => {
    await api().patch('/api/v1/admin/moderation/reports/123').set(A()).send({ status: 'resolved' }).expect(422);
    await api().patch(`/api/v1/admin/moderation/reports/${NO_ID}`).set(A()).send({ status: 'resolved' }).expect(404);
    const u = await userLogin(ctx);
    const r = await newReport(u.token);
    await api().patch(`/api/v1/admin/moderation/reports/${r.id}`).set(A()).send({ status: 'apagada' }).expect(422);
  });
});

describe('C-06 — moderação de fotos', () => {
  const png = () =>
    sharp({ create: { width: 32, height: 24, channels: 3, background: { r: 200, g: 30, b: 30 } } })
      .png()
      .toBuffer();

  async function upload(token: string, kind: 'photo' | 'damage' = 'photo') {
    const req = api()
      .post(`/api/v1/stops/${await stopIdOf('P001')}/photos`)
      .set(auth(token))
      .attach('photo', await png(), 'foto.png')
      .field('kind', kind);
    if (kind === 'damage') req.field('description', 'Abrigo quebrado');
    return (await req.expect(201)).body.data;
  }

  it('lista fotos pendentes com miniatura embutida e dados do ponto', async () => {
    const u = await userLogin(ctx);
    const p = await upload(u.token);
    const res = await api().get('/api/v1/admin/moderation/photos?status=pending').set(A()).expect(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({
        id: p.id,
        status: 'pending',
        kind: 'photo',
        author: 'Carla Souza',
        stop: expect.objectContaining({ code: 'P001' }),
      }),
    ]);
    expect(res.body.data[0].imageDataUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect((await api().get('/api/v1/admin/moderation/photos?status=approved').set(A()).expect(200)).body.data).toEqual([]);
  });

  it('foto sem arquivo no disco aparece sem miniatura', async () => {
    const u = await userLogin(ctx);
    await ctx.deps.db.query(
      "INSERT INTO stop_photos (stop_id, user_id, file_name, mime, bytes) VALUES ($1, $2, 'sumiu.jpg', 'image/jpeg', 10)",
      [await stopIdOf('P002'), u.id],
    );
    const res = await api().get('/api/v1/admin/moderation/photos').set(A()).expect(200);
    expect(res.body.data[0]).toMatchObject({ imageDataUrl: null, stop: { code: 'P002' } });
  });

  it('aprovar publica a foto, notifica e credita 15 pontos (uma vez)', async () => {
    const u = await userLogin(ctx);
    const p = await upload(u.token);
    const stopId = await stopIdOf('P001');
    expect((await api().get(`/api/v1/stops/${stopId}/photos`).expect(200)).body.data).toEqual([]);
    const res = await api().patch(`/api/v1/admin/moderation/photos/${p.id}`).set(A()).send({ status: 'approved' }).expect(200);
    expect(res.body.data).toEqual({ id: p.id, status: 'approved', pointsAwarded: 15 });
    expect(await points(u.id)).toBe(15);
    expect(await titles(u.id)).toContain('Foto aprovada');
    const pub = await api().get(`/api/v1/stops/${stopId}/photos`).expect(200);
    expect(pub.body.data.map((x: { id: string }) => x.id)).toEqual([p.id]);
    const again = await api().patch(`/api/v1/admin/moderation/photos/${p.id}`).set(A()).send({ status: 'approved' }).expect(200);
    expect(again.body.data.pointsAwarded).toBe(0);
    const logs = await auditRows(ctx, 'admin.photo.status_changed');
    expect(logs[1]).toMatchObject({ entity: 'stop_photo', entity_id: p.id, details: { from: 'pending', to: 'approved' } });
  });

  it('recusar notifica sem pontos; voltar para pendente não notifica', async () => {
    const u = await userLogin(ctx);
    const p = await upload(u.token);
    const res = await api().patch(`/api/v1/admin/moderation/photos/${p.id}`).set(A()).send({ status: 'rejected' }).expect(200);
    expect(res.body.data.pointsAwarded).toBe(0);
    expect(await titles(u.id)).toContain('Foto não aprovada');
    const n = (await titles(u.id)).length;
    await api().patch(`/api/v1/admin/moderation/photos/${p.id}`).set(A()).send({ status: 'pending' }).expect(200);
    expect((await titles(u.id)).length).toBe(n);
    expect(await points(u.id)).toBe(0);
  });

  it('foto de ponto danificado vira denúncia com a foto anexada (photoId na moderação)', async () => {
    const u = await userLogin(ctx);
    const p = await upload(u.token, 'damage');
    const reps = await api().get('/api/v1/admin/moderation/reports?category=stop').set(A()).expect(200);
    expect(reps.body.data[0]).toMatchObject({
      photoId: p.id,
      category: 'stop',
      stop: expect.objectContaining({ id: await stopIdOf('P001') }),
    });
  });

  it('id inválido → 422; inexistente → 404; status desconhecido → 422', async () => {
    await api().patch('/api/v1/admin/moderation/photos/abc').set(A()).send({ status: 'approved' }).expect(422);
    await api().patch(`/api/v1/admin/moderation/photos/${NO_ID}`).set(A()).send({ status: 'approved' }).expect(404);
    await api().patch(`/api/v1/admin/moderation/photos/${NO_ID}`).set(A()).send({ status: 'ok' }).expect(422);
    await api().get('/api/v1/admin/moderation/photos?status=ok').set(A()).expect(422);
  });
});

describe('C-06 — moderação de sugestões', () => {
  async function suggest(token: string, message = 'Seria ótimo ter modo escuro no mapa') {
    return (await api().post('/api/v1/me/suggestions').set(auth(token)).send({ category: 'app', message }).expect(201)).body.data;
  }

  it('lista com autor e filtra por status', async () => {
    const u = await userLogin(ctx);
    const s = await suggest(u.token);
    const res = await api().get('/api/v1/admin/moderation/suggestions').set(A()).expect(200);
    expect(res.body.data).toEqual([expect.objectContaining({ id: s.id, protocol: s.protocol, status: 'received', author: 'Carla Souza' })]);
    expect((await api().get('/api/v1/admin/moderation/suggestions?status=done').set(A()).expect(200)).body.data).toEqual([]);
    await api().get('/api/v1/admin/moderation/suggestions?status=feita').set(A()).expect(422);
  });

  it('implementada (done) notifica e credita 20 pontos; outros status só notificam', async () => {
    const u = await userLogin(ctx);
    const s = await suggest(u.token);
    const rev = await api().patch(`/api/v1/admin/moderation/suggestions/${s.id}`).set(A()).send({ status: 'in_review' }).expect(200);
    expect(rev.body.data.pointsAwarded).toBe(0);
    const done = await api().patch(`/api/v1/admin/moderation/suggestions/${s.id}`).set(A()).send({ status: 'done' }).expect(200);
    expect(done.body.data).toEqual({ id: s.id, status: 'done', pointsAwarded: 20 });
    expect(await points(u.id)).toBe(20);
    const t = await titles(u.id);
    expect(t.filter((x) => x.startsWith('Sugestão ')).length).toBeGreaterThanOrEqual(3);
    const logs = await auditRows(ctx, 'admin.suggestion.status_changed');
    expect(logs[0]).toMatchObject({ entity: 'suggestion', entity_id: s.id, details: { from: 'in_review', to: 'done' } });
    expectNoSecrets(logs);
  });

  it('sugestão de usuário excluído: muda status sem notificar ninguém', async () => {
    const u = await userLogin(ctx);
    const s = await suggest(u.token);
    await ctx.deps.db.query('DELETE FROM users WHERE id = $1', [u.id]);
    const res = await api().patch(`/api/v1/admin/moderation/suggestions/${s.id}`).set(A()).send({ status: 'done' }).expect(200);
    expect(res.body.data.pointsAwarded).toBe(0);
  });

  it('id inválido → 422; inexistente → 404', async () => {
    await api().patch('/api/v1/admin/moderation/suggestions/1').set(A()).send({ status: 'done' }).expect(422);
    await api().patch(`/api/v1/admin/moderation/suggestions/${NO_ID}`).set(A()).send({ status: 'done' }).expect(404);
  });
});

describe('RF63/C-08 — auditoria', () => {
  it('lista ações com autor, filtra por ação e autor, e pagina por id', async () => {
    const other = await adminLogin(ctx, { name: 'Davi Operador', email: 'davi@email.com' });
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'Centro', fareCents: 500 }).expect(201);
    await api().post('/api/v1/admin/fares').set(auth(other.token)).send({ code: 'B', name: 'Bairro', fareCents: 400 }).expect(201);
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'C', name: 'Distante', fareCents: 600 }).expect(201);

    const res = await api().get('/api/v1/admin/audit?action=admin.fare_zone').set(A()).expect(200);
    expect(res.body.data).toHaveLength(3);
    expect(res.body.data[0]).toMatchObject({
      action: 'admin.fare_zone.created',
      entity: 'fare_zone',
      actor: { name: 'Ana Gestora', email: 'admin@email.com' },
    });
    expect(res.body.meta.nextBefore).toBeNull();

    const byDavi = await api().get('/api/v1/admin/audit?action=admin.&actor=davi').set(A()).expect(200);
    expect(byDavi.body.data).toHaveLength(1);
    expect(byDavi.body.data[0].actor.name).toBe('Davi Operador');

    const page1 = await api().get('/api/v1/admin/audit?action=admin.fare_zone&limit=2').set(A()).expect(200);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.meta.nextBefore).toBe(page1.body.data[1].id);
    const page2 = await api()
      .get(`/api/v1/admin/audit?action=admin.fare_zone&limit=2&before=${page1.body.meta.nextBefore}`)
      .set(A())
      .expect(200);
    expect(page2.body.data).toHaveLength(1);
    expect(page2.body.meta.nextBefore).toBeNull();
  });

  it('filtra por período (datas locais) e trata curingas de LIKE como texto', async () => {
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'Centro', fareCents: 500 }).expect(201);
    // A auditoria usa o relógio do banco: o dia de hoje (real) tem registros, um dia distante não
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const hit = await api().get(`/api/v1/admin/audit?from=${today}&to=${today}`).set(A()).expect(200);
    expect(hit.body.data.length).toBeGreaterThan(0);
    const miss = await api().get('/api/v1/admin/audit?from=2001-01-01&to=2001-01-02').set(A()).expect(200);
    expect(miss.body.data).toEqual([]);
    // "%" e "_" valem como texto: não viram curinga
    expect((await api().get('/api/v1/admin/audit?action=%25').set(A()).expect(200)).body.data).toEqual([]);
    expect((await api().get('/api/v1/admin/audit?action=admin.fare_').set(A()).expect(200)).body.data).toHaveLength(1);
    expect((await api().get('/api/v1/admin/audit?action=admin.fare_zone.created').set(A()).expect(200)).body.data).toHaveLength(1);
    expect((await api().get('/api/v1/admin/audit?action=admin.fare%5Fzone').set(A()).expect(200)).body.data).toHaveLength(1);
    expect((await api().get('/api/v1/admin/audit?action=admin.fareXzone').set(A()).expect(200)).body.data).toEqual([]);
    await api().get('/api/v1/admin/audit?from=ontem').set(A()).expect(422);
    await api().get('/api/v1/admin/audit?limit=999').set(A()).expect(422);
  });

  it('nenhum registro de auditoria (incluindo login e 2FA) contém senha, token, código ou número de cartão', async () => {
    const u = await userLogin(ctx);
    // Cartão com número: a auditoria do cartão (se houver) não pode guardar o número
    await api().post('/api/v1/me/cards').set(auth(u.token)).send({ nickname: 'Meu cartão', number: '1234567890123456', type: 'comum' });
    await api().post('/api/v1/auth/login').send({ email: 'usuario@email.com', password: 'Errada@123' }).expect(401);
    await api().post('/api/v1/admin/fares').set(A()).send({ code: 'A', name: 'Centro', fareCents: 500 }).expect(201);
    const all = await api().get('/api/v1/admin/audit?limit=200').set(A()).expect(200);
    const actions = all.body.data.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['mfa.enabled', 'admin.fare_zone.created', 'auth.login_failed']));
    const fare = all.body.data.find((a: { action: string }) => a.action === 'admin.fare_zone.created');
    expect(fare.details).toEqual({ code: '[omitido]', name: 'Centro', fareCents: 500 });
    expectNoSecrets(all.body.data, ['Errada@123', '1234567890123456', admin.secret, ...admin.recoveryCodes]);
    expect(JSON.stringify(all.body.data)).not.toMatch(/eyJ[\w-]+\.[\w-]+\./);
  });
});
