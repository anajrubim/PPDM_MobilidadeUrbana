import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { MAX_PHOTO_BYTES, MAX_PHOTO_SIDE, MAX_PHOTOS_PER_DAY } from '../src/modules/media/photos.js';
import { auth, registerAndLogin, useTestApp } from './helpers.js';

const UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), 'dmr-photos-'));
const ctx = useTestApp({ withNetwork: true, env: { UPLOAD_DIR } });
const api = () => request(ctx.app);
afterAll(() => rmSync(UPLOAD_DIR, { recursive: true, force: true }));

const png = (width = 64, height = 48) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 30, b: 60 } } })
    .png()
    .toBuffer();

/** JPEG com EXIF (autor e descrição) — tem de sair limpo. */
const jpegWithExif = () =>
  sharp({ create: { width: 40, height: 30, channels: 3, background: '#3366aa' } })
    .jpeg()
    .withExif({ IFD0: { Artist: 'Fulano de Tal', ImageDescription: 'Casa do Fulano' } })
    .toBuffer();

async function stopId(): Promise<number> {
  const { rows } = await ctx.deps.db.query<{ id: number }>("SELECT id FROM stops WHERE name = 'Terminal Central'");
  return rows[0]!.id;
}

async function upload(token: string, buf: Buffer, fields: Record<string, string> = {}, filename = 'foto.png') {
  const req = api()
    .post(`/api/v1/stops/${await stopId()}/photos`)
    .set(auth(token));
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  return req.attach('photo', buf, filename);
}

describe('US48 — envio de foto do ponto', () => {
  it('aceita PNG, converte para JPEG e deixa pendente de moderação', async () => {
    const { token, id } = await registerAndLogin(ctx);
    const res = await upload(token, await png(), { lat: '-23.18', lng: '-45.88' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ stopId: await stopId(), kind: 'photo', status: 'pending', mine: true, report: null });
    expect(res.body.data.url).toMatch(/^\/api\/v1\/media\/[0-9a-f-]{36}\.jpg$/);
    const { rows } = await ctx.deps.db.query('SELECT mime, bytes, lat, lng, user_id FROM stop_photos');
    expect(rows[0]).toMatchObject({ mime: 'image/jpeg', lat: -23.18, lng: -45.88, user_id: id });
    // notificação de confirmação
    const n = await api().get('/api/v1/me/notifications').set(auth(token)).expect(200);
    expect(n.body.data.items[0].title).toBe('Foto enviada');
  });

  it('remove o EXIF e reduz fotos grandes', async () => {
    const { token } = await registerAndLogin(ctx);
    const exifRes = await upload(token, await jpegWithExif(), {}, 'foto.jpg');
    expect(exifRes.status).toBe(201);
    const file = exifRes.body.data.url.split('/').pop();
    const stored = await sharp(path.join(UPLOAD_DIR, file)).metadata();
    expect(stored.format).toBe('jpeg');
    expect(stored.exif).toBeUndefined();

    const big = await upload(token, await png(MAX_PHOTO_SIDE + 400, 100));
    expect(big.status).toBe(201);
    const meta = await sharp(path.join(UPLOAD_DIR, big.body.data.url.split('/').pop())).metadata();
    expect(meta.width).toBe(MAX_PHOTO_SIDE);
  });

  it('recusa arquivo que não é imagem, imagem corrompida e envio sem foto', async () => {
    const { token } = await registerAndLogin(ctx);
    const before = readdirSync(UPLOAD_DIR).length;
    const txt = await upload(token, Buffer.from('não sou uma imagem'), {}, 'foto.png');
    expect(txt.status).toBe(415);
    expect(txt.body.error.code).toBe('unsupported_media');
    // assinatura de PNG com conteúdo inválido
    const broken = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]);
    const bad = await upload(token, broken);
    expect(bad.status).toBe(415);
    expect(bad.body.error.message).toMatch(/ler a imagem/);
    const none = await api()
      .post(`/api/v1/stops/${await stopId()}/photos`)
      .set(auth(token))
      .field('kind', 'photo');
    expect(none.status).toBe(400);
    expect(readdirSync(UPLOAD_DIR).length).toBe(before);
  });

  it(`recusa arquivo acima de ${MAX_PHOTO_BYTES / 1024 / 1024} MB (413) e campo com outro nome (400)`, async () => {
    const { token } = await registerAndLogin(ctx);
    const huge = Buffer.concat([await png(), Buffer.alloc(MAX_PHOTO_BYTES + 1)]);
    const res = await upload(token, huge);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('payload_too_large');
    const wrongField = await api()
      .post(`/api/v1/stops/${await stopId()}/photos`)
      .set(auth(token))
      .attach('arquivo', await png(), 'f.png');
    expect(wrongField.status).toBe(400);
  });

  it('ponto inexistente → 404; sem login → 401; tipo inválido → 422', async () => {
    const { token } = await registerAndLogin(ctx);
    const missing = await api()
      .post('/api/v1/stops/999999/photos')
      .set(auth(token))
      .attach('photo', await png(), 'f.png');
    expect(missing.status).toBe(404);
    const anon = await api()
      .post(`/api/v1/stops/${await stopId()}/photos`)
      .attach('photo', await png(), 'f.png');
    expect(anon.status).toBe(401);
    expect((await upload(token, await png(), { kind: 'selfie' })).status).toBe(422);
  });

  it('RF41 — foto de ponto danificado exige descrição e abre uma denúncia', async () => {
    const { token } = await registerAndLogin(ctx);
    const noDesc = await upload(token, await png(), { kind: 'damage' });
    expect(noDesc.status).toBe(422);
    expect(noDesc.body.error.details[0].field).toBe('description');
    const res = await upload(token, await png(), { kind: 'damage', description: 'Abrigo quebrado e sem banco' });
    expect(res.status).toBe(201);
    expect(res.body.data.report).toEqual({ id: expect.any(String), protocol: expect.stringMatching(/^DEN-2026-\d{6}$/) });
    const { rows } = await ctx.deps.db.query('SELECT category, photo_id, stop_id FROM reports');
    expect(rows[0]).toEqual({ category: 'stop', photo_id: res.body.data.id, stop_id: await stopId() });
    const n = await api().get('/api/v1/me/notifications').set(auth(token)).expect(200);
    expect(n.body.data.items[0].title).toBe('Denúncia registrada');
  });

  it(`no máximo ${MAX_PHOTOS_PER_DAY} fotos por dia`, async () => {
    const { token, id } = await registerAndLogin(ctx);
    const sid = await stopId();
    for (let i = 0; i < MAX_PHOTOS_PER_DAY; i++) {
      await ctx.deps.db.query(
        "INSERT INTO stop_photos (stop_id, user_id, file_name, mime, bytes, created_at) VALUES ($1, $2, $3, 'image/jpeg', 1, $4)",
        [sid, id, `x${i}.jpg`, ctx.now.value],
      );
    }
    const res = await upload(token, await png());
    expect(res.status).toBe(429);
  });
});

describe('US48 — quem vê as fotos', () => {
  async function pendingPhoto() {
    const author = await registerAndLogin(ctx);
    const res = await upload(author.token, await png());
    expect(res.status).toBe(201);
    return { author, photo: res.body.data as { id: string; url: string } };
  }

  it('pendente não aparece para os outros nem no arquivo; o autor vê', async () => {
    const { author, photo } = await pendingPhoto();
    const other = await registerAndLogin(ctx, { email: 'b@email.com' });
    const sid = await stopId();
    expect((await api().get(`/api/v1/stops/${sid}/photos`).expect(200)).body.data).toEqual([]);
    expect((await api().get(`/api/v1/stops/${sid}/photos`).set(auth(other.token)).expect(200)).body.data).toEqual([]);
    const mine = await api().get(`/api/v1/stops/${sid}/photos`).set(auth(author.token)).expect(200);
    expect(mine.body.data).toEqual([expect.objectContaining({ id: photo.id, mine: true, status: 'pending' })]);

    await api().get(photo.url).expect(404);
    await api().get(photo.url).set(auth(other.token)).expect(404);
    const own = await api().get(photo.url).set(auth(author.token)).expect(200);
    expect(own.headers['content-type']).toBe('image/jpeg');
    expect(own.headers['cache-control']).toBe('private, no-store');
    expect(own.headers['x-content-type-options']).toBe('nosniff');
  });

  it('admin vê a pendente; aprovada fica pública com cache', async () => {
    const { photo } = await pendingPhoto();
    const admin = await registerAndLogin(ctx, { email: 'admin@email.com' });
    await ctx.deps.db.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    await api().get(photo.url).set(auth(admin.token)).expect(200);

    await ctx.deps.db.query("UPDATE stop_photos SET status = 'approved' WHERE id = $1", [photo.id]);
    const pub = await api().get(photo.url).expect(200);
    expect(pub.headers['cache-control']).toBe('public, max-age=86400');
    const gallery = await api()
      .get(`/api/v1/stops/${await stopId()}/photos`)
      .expect(200);
    expect(gallery.body.data).toEqual([expect.objectContaining({ id: photo.id, mine: false, status: 'approved' })]);
  });

  it('rejeitada some de novo; nome de arquivo inválido ou inexistente → 404', async () => {
    const { photo } = await pendingPhoto();
    await ctx.deps.db.query("UPDATE stop_photos SET status = 'rejected' WHERE id = $1", [photo.id]);
    await api().get(photo.url).expect(404);
    await api().get('/api/v1/media/..%2F..%2Fetc%2Fpasswd').expect(404);
    await api().get('/api/v1/media/00000000-0000-0000-0000-000000000000.jpg').expect(404);
    await api().get('/api/v1/stops/abc/photos').expect(422);
  });

  it('aprovada mas sem o arquivo no disco → 404', async () => {
    const { photo } = await pendingPhoto();
    await ctx.deps.db.query("UPDATE stop_photos SET status = 'approved' WHERE id = $1", [photo.id]);
    await unlink(path.join(UPLOAD_DIR, photo.url.split('/').pop()!));
    await api().get(photo.url).expect(404);
  });
});
