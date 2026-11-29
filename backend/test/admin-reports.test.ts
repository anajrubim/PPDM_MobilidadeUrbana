import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { csvCell, resolveRange, toCsv } from '../src/modules/admin/reports.js';
import { adminLogin, auditRows, expectNoSecrets, userLogin, type AdminSession } from './admin-helpers.js';
import { auth, FIXED_NOW, lineId, useTestApp } from './helpers.js';

const ctx = useTestApp({ withNetwork: true });
const api = () => request(ctx.app);
let admin: AdminSession;
const A = () => auth(admin.token);
const daysAgo = (d: number) => new Date(FIXED_NOW.getTime() - d * 86_400_000);
const db = () => ctx.deps.db;

beforeEach(async () => {
  admin = await adminLogin(ctx);
});

const text = (res: request.Response) => (typeof res.text === 'string' ? res.text : String(res.body));

async function usage(userId: string | null, kind: string, at: Date, lineIdValue: number | null = null) {
  await db().query('INSERT INTO usage_events (user_id, kind, line_id, created_at) VALUES ($1, $2, $3, $4)', [
    userId,
    kind,
    lineIdValue,
    at,
  ]);
}
async function trip(userId: string, outcome: string | null, at: Date) {
  await db().query(
    `INSERT INTO trips (user_id, line_code, origin_label, dest_label, duration_min, distance_m, boarding_outcome, created_at)
     VALUES ($1, '175', 'A', 'B', 10, 1000, $2, $3)`,
    [userId, outcome, at],
  );
}
async function rating(userId: string, line: number, score: number, at: Date) {
  await db().query('INSERT INTO line_ratings (user_id, line_id, score, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)', [
    userId,
    line,
    score,
    at,
  ]);
}
async function report(userId: string, line: number, category: string, at: Date, status = 'received') {
  const { rows } = await db().query<{ id: string }>(
    `INSERT INTO reports (protocol, user_id, line_id, category, status, created_at) VALUES ('DEN-' || gen_random_uuid(), $1, $2, $3, $4, $5) RETURNING id`,
    [userId, line, category, status, at],
  );
  return rows[0]!.id;
}

describe('US35 — período dos relatórios', () => {
  it('resolveRange: padrão de 30 dias, inclusivo, e limites', () => {
    expect(resolveRange(FIXED_NOW)).toEqual({ from: '2026-08-23', to: '2026-09-21', days: 30 });
    expect(resolveRange(FIXED_NOW, '2026-09-01', '2026-09-01')).toMatchObject({ days: 1 });
    expect(() => resolveRange(FIXED_NOW, '2026-09-10', '2026-09-01')).toThrow(/antes da final/);
    expect(() => resolveRange(FIXED_NOW, '2025-01-01', '2026-09-01')).toThrow(/366/);
  });

  it('API: período invertido ou longo demais → 400; data ou formato inválidos → 422', async () => {
    await api().get('/api/v1/admin/reports/usage?from=2026-09-10&to=2026-09-01').set(A()).expect(400);
    await api().get('/api/v1/admin/reports/ratings?from=2024-01-01&to=2026-09-01').set(A()).expect(400);
    await api().get('/api/v1/admin/reports/usage?from=21/09/2026').set(A()).expect(422);
    await api().get('/api/v1/admin/reports/ratings?format=xlsx').set(A()).expect(422);
  });
});

describe('US35 — relatório de uso', () => {
  it('séries diárias sem buracos, KPIs e linhas mais buscadas respeitam o período', async () => {
    const u1 = await userLogin(ctx, 'u1@email.com');
    const u2 = await userLogin(ctx, 'u2@email.com');
    const id175 = await lineId(ctx, '175');
    const id232 = await lineId(ctx, '232');
    await db().query('UPDATE users SET created_at = $2 WHERE id = $1', [u1.id, daysAgo(2)]);
    await db().query('UPDATE users SET created_at = $2 WHERE id = $1', [u2.id, daysAgo(60)]);
    await usage(u1.id, 'login', daysAgo(1));
    await usage(u2.id, 'login', daysAgo(1));
    await usage(u1.id, 'plan', daysAgo(1));
    await usage(u1.id, 'line_search', daysAgo(3), id175);
    await usage(u1.id, 'line_view', daysAgo(3), id175);
    await usage(u2.id, 'line_view', daysAgo(3), id175);
    await usage(u2.id, 'line_view', daysAgo(4), id232);
    await usage(null, 'qr_scan', daysAgo(2));
    await usage(null, 'voice_search', daysAgo(2));
    await usage(u2.id, 'line_view', daysAgo(20), id232); // fora do período curto
    await trip(u1.id, 'ok', daysAgo(1));
    await trip(u1.id, 'missed', daysAgo(1));
    await trip(u1.id, null, daysAgo(1));

    const res = await api().get('/api/v1/admin/reports/usage?from=2026-09-14&to=2026-09-21').set(A()).expect(200);
    const d = res.body.data;
    expect(d).toMatchObject({ from: '2026-09-14', to: '2026-09-21' });
    expect(d.activeByDay).toHaveLength(8);
    expect(d.activeByDay.find((x: { date: string }) => x.date === '2026-09-20').value).toBe(2);
    expect(d.activeByDay.find((x: { date: string }) => x.date === '2026-09-15').value).toBe(0);
    expect(d.signupsByDay.reduce((a: number, x: { value: number }) => a + x.value, 0)).toBe(1);
    expect(d.plansByDay.find((x: { date: string }) => x.date === '2026-09-20').value).toBe(1);
    expect(d.kpis).toMatchObject({
      active7: 2,
      active30: 2,
      users: 2,
      qrScans: 1,
      voiceSearches: 1,
      lineSearches: 1,
      boardingSuccessRate: 50,
      boardingFeedbacks: 2,
    });
    expect(d.topLines[0]).toMatchObject({ lineId: id175, code: '175', searches: 1, views: 2 });
    expect(d.topLines[1]).toMatchObject({ code: '232', views: 1 });

    const wide = await api().get('/api/v1/admin/reports/usage?from=2026-08-01&to=2026-09-21').set(A()).expect(200);
    expect(wide.body.data.topLines.find((t: { code: string }) => t.code === '232').views).toBe(2);
    expect(wide.body.data.signupsByDay.reduce((a: number, x: { value: number }) => a + x.value, 0)).toBe(1);
  });

  it('sem dados: zeros e taxa de embarque nula', async () => {
    const res = await api().get('/api/v1/admin/reports/usage').set(A()).expect(200);
    expect(res.body.data.activeByDay).toHaveLength(30);
    expect(res.body.data.kpis).toMatchObject({ active7: 0, boardingSuccessRate: null, boardingFeedbacks: 0 });
    expect(res.body.data.topLines).toEqual([]);
  });

  it('exporta CSV (;, BOM, nome com a data) e audita a exportação', async () => {
    const res = await api().get('/api/v1/admin/reports/usage?format=csv&from=2026-09-20&to=2026-09-21').set(A()).buffer(true).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv; charset=utf-8/);
    expect(res.headers['content-disposition']).toBe('attachment; filename="relatorio-uso-2026-09-21.csv"');
    const body = text(res);
    expect(body.charCodeAt(0)).toBe(0xfeff);
    expect(body).toContain('Relatório de uso — 2026-09-20 a 2026-09-21');
    expect(body).toContain('Data;Ativos\r\n2026-09-20;0\r\n2026-09-21;0');
    const logs = await auditRows(ctx, 'admin.report.exported');
    expect(logs[0]).toMatchObject({ entity_id: 'usage', details: { format: 'csv', from: '2026-09-20', to: '2026-09-21', days: 2 } });
    expectNoSecrets(logs);
  });

  it('JSON só é auditado quando pedido explicitamente como exportação (format=json)', async () => {
    await api().get('/api/v1/admin/reports/usage').set(A()).expect(200);
    expect(await auditRows(ctx, 'admin.report.exported')).toHaveLength(0);
    await api().get('/api/v1/admin/reports/usage?format=json').set(A()).expect(200);
    await api().get('/api/v1/admin/reports/ratings?format=json').set(A()).expect(200);
    const logs = await auditRows(ctx, 'admin.report.exported');
    expect(logs.map((l) => [l.entity_id, l.details.format])).toEqual([
      ['ratings', 'json'],
      ['usage', 'json'],
    ]);
  });

  it('CSV protege contra injeção de fórmula em nomes vindos do banco', async () => {
    const id = await lineId(ctx, '232');
    await db().query(`UPDATE lines SET name = '=HYPERLINK("http://mal.example";"x")' WHERE id = $1`, [id]);
    await ctx.app.cache.reload();
    await usage(null, 'line_view', daysAgo(1), id);
    const res = await api().get('/api/v1/admin/reports/usage?format=csv').set(A()).buffer(true).expect(200);
    const body = text(res);
    expect(body).toContain(`"'=HYPERLINK(""http://mal.example"";""x"")"`);
    expect(body).not.toMatch(/(^|;)=HYPERLINK/m);
  });
});

describe('US36 — células de CSV seguras', () => {
  it.each([
    ['=1+1', "'=1+1"],
    ['+55 12', "'+55 12"],
    ['-2', "'-2"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\tx', "'\tx"],
    ['texto;com;ponto', '"texto;com;ponto"'],
    ['aspas "duplas"', '"aspas ""duplas"""'],
    ['quebra\nlinha', '"quebra\nlinha"'],
    [null, ''],
    [42, '42'],
  ])('csvCell(%j) → %j', (input, out) => {
    expect(csvCell(input)).toBe(out);
  });

  it('toCsv: BOM, seções separadas por linha vazia e CRLF', () => {
    const out = toCsv([{ title: 'T', header: ['a', 'b'], rows: [[1, '=x']] }]);
    expect(out).toBe("﻿T\r\na;b\r\n1;'=x\r\n");
  });
});

describe('US35/RF37 — relatório de avaliações', () => {
  it('média por linha, distribuição, evolução semanal, piores linhas e denúncias por categoria no período', async () => {
    const users = await Promise.all(['r1', 'r2', 'r3'].map((n) => userLogin(ctx, `${n}@email.com`)));
    const id175 = await lineId(ctx, '175');
    const id232 = await lineId(ctx, '232');
    await rating(users[0]!.id, id175, 5, daysAgo(1));
    await rating(users[1]!.id, id175, 4, daysAgo(2));
    await rating(users[2]!.id, id232, 1, daysAgo(3));
    await rating(users[0]!.id, id232, 2, daysAgo(90)); // fora do período
    await report(users[0]!.id, id175, 'delay', daysAgo(1));
    await report(users[1]!.id, id175, 'delay', daysAgo(2));
    await report(users[2]!.id, id232, 'vehicle', daysAgo(2));
    await report(users[2]!.id, id232, 'safety', daysAgo(100)); // fora

    const res = await api().get('/api/v1/admin/reports/ratings').set(A()).expect(200);
    const d = res.body.data;
    expect(d.kpis).toEqual({ average: 3.33, ratings: 3, reports: 3 });
    expect(d.byLine).toEqual([
      expect.objectContaining({ lineId: id175, code: '175', average: 4.5, count: 2 }),
      expect.objectContaining({ lineId: id232, code: '232', average: 1, count: 1 }),
    ]);
    expect(d.worstLines[0]).toMatchObject({ code: '232' });
    expect(d.distribution).toEqual([
      { score: 1, count: 1 },
      { score: 2, count: 0 },
      { score: 3, count: 0 },
      { score: 4, count: 1 },
      { score: 5, count: 1 },
    ]);
    expect(d.weekly.reduce((a: number, w: { count: number }) => a + w.count, 0)).toBe(3);
    expect(d.reportsByCategory).toEqual([
      { category: 'delay', label: 'Atraso grande', count: 2 },
      { category: 'vehicle', label: 'Veículo com defeito', count: 1 },
    ]);

    const old = await api().get('/api/v1/admin/reports/ratings?from=2026-06-01&to=2026-07-01').set(A()).expect(200);
    expect(old.body.data.kpis).toEqual({ average: 2, ratings: 1, reports: 1 });
    expect(old.body.data.reportsByCategory).toEqual([{ category: 'safety', label: 'Segurança', count: 1 }]);
    // Fim do período antes das avaliações recentes: elas ficam de fora
    const cut = await api().get('/api/v1/admin/reports/ratings?from=2026-09-01&to=2026-09-19').set(A()).expect(200);
    expect(cut.body.data.kpis).toMatchObject({ ratings: 2, average: 2.5 });
  });

  it('sem avaliações: média nula', async () => {
    const res = await api().get('/api/v1/admin/reports/ratings').set(A()).expect(200);
    expect(res.body.data.kpis).toEqual({ average: null, ratings: 0, reports: 0 });
    expect(res.body.data.byLine).toEqual([]);
  });

  it('exporta CSV de avaliações com todas as seções', async () => {
    const u = await userLogin(ctx);
    await rating(u.id, await lineId(ctx, '175'), 3, daysAgo(1));
    await report(u.id, await lineId(ctx, '175'), 'delay', daysAgo(1));
    const res = await api().get('/api/v1/admin/reports/ratings?format=csv').set(A()).buffer(true).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toBe('attachment; filename="relatorio-avaliacoes-2026-09-21.csv"');
    const body = text(res);
    for (const s of ['Média por linha', 'Distribuição das notas', 'Evolução semanal', 'Denúncias por categoria', 'Atraso grande;1'])
      expect(body).toContain(s);
    expect(body).toMatch(/175;[^;]+;3;1/);
    const logs = await auditRows(ctx, 'admin.report.exported');
    expect(logs[0]).toMatchObject({ entity_id: 'ratings', details: { format: 'csv' } });
  });
});

describe('B-02 — visão geral do painel', () => {
  it('KPIs: ativos, linhas ativas, denúncias e sugestões abertas, fotos pendentes, média e manutenções', async () => {
    const u = await userLogin(ctx);
    const id175 = await lineId(ctx, '175');
    await usage(u.id, 'login', daysAgo(1));
    await usage(u.id, 'login', daysAgo(20));
    await rating(u.id, id175, 4, daysAgo(1));
    await report(u.id, id175, 'delay', daysAgo(1));
    await report(u.id, id175, 'vehicle', daysAgo(1), 'resolved');
    await db().query(
      "INSERT INTO suggestions (user_id, protocol, category, message) VALUES ($1, 'SUG-X-1', 'app', 'Uma sugestão qualquer')",
      [u.id],
    );
    await db().query(
      "INSERT INTO stop_photos (stop_id, user_id, file_name, mime, bytes) VALUES ((SELECT id FROM stops WHERE code = 'P001'), $1, 'x.jpg', 'image/jpeg', 10)",
      [u.id],
    );
    const res = await api().get('/api/v1/admin/overview').set(A()).expect(200);
    expect(res.body.data).toEqual({
      active7: 1,
      active30: 1,
      activeLines: 9,
      openReports: 1,
      averageRating: 4,
      pendingPhotos: 1,
      openSuggestions: 1,
      upcomingMaintenance: 0,
    });
  });
});
