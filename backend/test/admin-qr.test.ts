import type { Request } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Deps } from '../src/app.js';
import { stopQrUrl } from '../src/modules/admin/qr.js';
import { adminLogin, auditRows, type AdminSession } from './admin-helpers.js';
import { auth, useTestApp } from './helpers.js';

const ctx = useTestApp({ withNetwork: true });
const api = () => request(ctx.app);
let admin: AdminSession;
const A = () => auth(admin.token);
const stopIdOf = async (code: string) =>
  (await ctx.deps.db.query<{ id: number }>('SELECT id FROM stops WHERE code = $1', [code])).rows[0]!.id;
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

beforeEach(async () => {
  admin = await adminLogin(ctx);
});

describe('C-07 — QR de uma parada', () => {
  it('PNG (padrão): imagem válida com nome do arquivo pelo código', async () => {
    const id = await stopIdOf('P001');
    const res = await api().get(`/api/v1/admin/stops/${id}/qr`).set(A()).buffer(true).parse(binary).expect(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-disposition']).toBe('inline; filename="qr-P001.png"');
    expect([...(res.body as Buffer).subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });

  it('SVG', async () => {
    const res = await api()
      .get(`/api/v1/admin/stops/${await stopIdOf('P001')}/qr?format=svg`)
      .set(A())
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect(res.headers['content-type']).toMatch(/^image\/svg\+xml/);
    expect((res.body as Buffer).toString()).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
  });

  it('JSON traz o endereço público /p/<código> e o PNG em data URL', async () => {
    const res = await api()
      .get(`/api/v1/admin/stops/${await stopIdOf('P002')}/qr?format=json`)
      .set(A())
      .expect(200);
    expect(res.body.data).toMatchObject({
      code: 'P002',
      name: expect.any(String),
      pngDataUrl: expect.stringMatching(/^data:image\/png;base64,/),
    });
    expect(res.body.data.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/p\/P002$/);
  });

  it('parada inexistente → 404; id ou formato inválidos → 422', async () => {
    await api().get('/api/v1/admin/stops/999999/qr').set(A()).expect(404);
    await api().get('/api/v1/admin/stops/abc/qr').set(A()).expect(422);
    await api()
      .get(`/api/v1/admin/stops/${await stopIdOf('P001')}/qr?format=gif`)
      .set(A())
      .expect(422);
  });

  it('stopQrUrl usa PUBLIC_SHARE_URL (sem o /s) quando configurado, e codifica o código', () => {
    const req = { protocol: 'http', get: () => 'api.local:3000' } as unknown as Request;
    const withShare = { config: { PUBLIC_SHARE_URL: 'https://mobi.example/s/' } } as unknown as Deps;
    const without = { config: { PUBLIC_SHARE_URL: '' } } as unknown as Deps;
    expect(stopQrUrl(withShare, req, 'P001')).toBe('https://mobi.example/p/P001');
    expect(stopQrUrl(without, req, 'A B')).toBe('http://api.local:3000/p/A%20B');
  });
});

describe('C-07 — folha A4 de QR', () => {
  it('gera HTML com um cartão por parada (sem repetir), CSP restrita e auditoria', async () => {
    const [a, b] = [await stopIdOf('P001'), await stopIdOf('P002')];
    const res = await api().get(`/api/v1/admin/stops/qr-sheet?ids=${a},${b},${a},999999`).set(A()).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.text.match(/class="card"/g)).toHaveLength(2);
    expect(res.text).toContain('<strong>P001</strong>');
    expect(res.text).toContain('<strong>P002</strong>');
    const logs = await auditRows(ctx, 'admin.qr.sheet');
    expect(logs[0]).toMatchObject({ entity: 'stop', details: { count: 2 } });
  });

  it('escapa o nome da parada no HTML', async () => {
    const id = await stopIdOf('P001');
    await ctx.deps.db.query(`UPDATE stops SET name = '<img src=x onerror=alert(1)> & "aspas"' WHERE id = $1`, [id]);
    await ctx.app.cache.reload();
    const res = await api().get(`/api/v1/admin/stops/qr-sheet?ids=${id}`).set(A()).expect(200);
    expect(res.text).not.toContain('<img src=x');
    expect(res.text).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;aspas&quot;');
  });

  it('limita a 60 paradas por folha', async () => {
    const { rows } = await ctx.deps.db.query<{ id: number }>('SELECT id FROM stops ORDER BY id LIMIT 70');
    const res = await api()
      .get(`/api/v1/admin/stops/qr-sheet?ids=${rows.map((r) => r.id).join(',')}`)
      .set(A())
      .expect(200);
    expect(res.text.match(/class="card"/g)!.length).toBe(Math.min(60, rows.length));
  });

  it('sem paradas válidas → 400; lista mal formada → 422', async () => {
    await api().get('/api/v1/admin/stops/qr-sheet?ids=999998,999999').set(A()).expect(400);
    await api().get('/api/v1/admin/stops/qr-sheet?ids=1;2').set(A()).expect(422);
    await api().get('/api/v1/admin/stops/qr-sheet').set(A()).expect(422);
  });
});

describe('US45 — link público do QR (/p/:codigo)', () => {
  it('no computador redireciona para o app web da parada (código sem diferenciar maiúsculas)', async () => {
    const id = await stopIdOf('P001');
    const res = await api().get('/p/p001').expect(302);
    expect(res.headers.location).toBe(`http://localhost:8081/stops/${id}`);
  });

  it('no celular abre página que tenta o deep link do app, com CSP', async () => {
    const id = await stopIdOf('P001');
    const res = await api().get('/p/P001').set('User-Agent', 'Mozilla/5.0 (Linux; Android 14)').expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.text).toContain(`mobilidade://stops/${id}`);
    expect(res.text).toContain(`http://localhost:8081/stops/${id}`);
  });

  it('no celular com ?web=1 vai direto para o app web', async () => {
    const res = await api().get('/p/P001?web=1').set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)').expect(302);
    expect(res.headers.location).toMatch(/\/stops\/\d+$/);
  });

  it('código inexistente → 404 em HTML; não exige login', async () => {
    const res = await api().get('/p/NAOEXISTE').expect(404);
    expect(res.text).toContain('Ponto não encontrado');
  });

  it('a URL gravada no QR leva à parada certa', async () => {
    const id = await stopIdOf('P003');
    const json = await api().get(`/api/v1/admin/stops/${id}/qr?format=json`).set(A()).expect(200);
    const res = await api().get(new URL(json.body.data.url).pathname).expect(302);
    expect(res.headers.location).toBe(`http://localhost:8081/stops/${id}`);
  });
});
