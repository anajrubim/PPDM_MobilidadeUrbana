import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { withTransaction } from '../../db/pool.js';
import { currentUser } from '../../lib/auth.js';
import { AppError, badRequest, notFound } from '../../lib/errors.js';
import { idParam, parse } from '../../lib/http.js';
import { cleanText } from '../community/text.js';
import { notify } from '../notifications/service.js';
import type { NetworkCache } from '../transit/network.js';

/** US48/RF41 — fotos de pontos de parada (e foto de ponto danificado com denúncia). */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS_PER_DAY = 10;
export const MAX_PHOTO_SIDE = 1600;

/** Tipo real pelo conteúdo (assinatura), não pela extensão nem pelo Content-Type do cliente. */
export function sniffImage(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const FILE_RE = /^[0-9a-f-]{36}\.jpg$/;

export interface PhotoRow {
  id: string;
  stop_id: number;
  user_id: string | null;
  file_name: string;
  mime: string;
  bytes: number;
  lat: number | null;
  lng: number | null;
  kind: 'photo' | 'damage';
  description: string | null;
  status: 'pending' | 'approved' | 'rejected';
  created_at: Date;
}

export const photoDto = (p: PhotoRow, me?: string) => ({
  id: p.id,
  stopId: p.stop_id,
  url: `/api/v1/media/${p.file_name}`,
  kind: p.kind,
  description: p.description,
  status: p.status,
  mine: !!me && p.user_id === me,
  createdAt: p.created_at.toISOString(),
});

export function photoRoutes(deps: Deps, cache: NetworkCache, requireAuth: RequestHandler): Router {
  const { db, config, clock, push } = deps;
  const r = Router();
  const dir = path.resolve(config.UPLOAD_DIR);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 10 } });

  const single: RequestHandler = (req, res, next) =>
    upload.single('photo')(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'payload_too_large', 'A foto pode ter no máximo 5 MB'));
        return next(badRequest('Envio inválido'));
      }
      next(err as Error | undefined);
    });

  // Galeria pública: só as aprovadas (e as próprias do usuário, mesmo pendentes)
  r.get('/stops/:id/photos', async (req, res) => {
    const stopId = parse(idParam, req.params.id);
    const me = req.user?.id;
    const { rows } = await db.query<PhotoRow>(
      `SELECT * FROM stop_photos WHERE stop_id = $1 AND (status = 'approved' OR user_id = $2) ORDER BY created_at DESC LIMIT 30`,
      [stopId, me ?? null],
    );
    res.json({ data: rows.map((p) => photoDto(p, me)) });
  });

  r.post('/stops/:id/photos', requireAuth, single, async (req, res) => {
    const stopId = parse(idParam, req.params.id);
    const net = await cache.get();
    const stop = net.stops.get(stopId);
    if (!stop) throw notFound('Ponto de parada');
    const body = parse(
      z.object({
        kind: z.enum(['photo', 'damage']).default('photo'),
        description: cleanText(500).nullable().optional(),
        lat: z.coerce.number().min(-90).max(90).optional(),
        lng: z.coerce.number().min(-180).max(180).optional(),
      }),
      req.body ?? {},
    );
    if (body.kind === 'damage' && !body.description) {
      throw new AppError(422, 'validation_error', 'Dados inválidos', [{ field: 'description', message: 'Descreva o problema do ponto' }]);
    }
    const file = req.file;
    if (!file) throw badRequest('Envie a foto no campo "photo"');
    if (!sniffImage(file.buffer)) throw new AppError(415, 'unsupported_media', 'O arquivo não é uma imagem JPEG, PNG ou WebP');
    let jpeg: Buffer;
    try {
      // Re-encoda: remove EXIF (localização, aparelho) e qualquer conteúdo escondido no arquivo
      jpeg = await sharp(file.buffer, { limitInputPixels: 50_000_000 })
        .rotate()
        .resize({ width: MAX_PHOTO_SIDE, height: MAX_PHOTO_SIDE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 70 })
        .toBuffer();
    } catch {
      throw new AppError(415, 'unsupported_media', 'Não foi possível ler a imagem');
    }
    const userId = currentUser(req).id;
    const now = clock();
    const fileName = `${randomUUID()}.jpg`;
    await mkdir(dir, { recursive: true });

    const { photo, report } = await withTransaction(db, async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`photo:${userId}`]);
      const { rows: n } = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM stop_photos WHERE user_id = $1 AND created_at > $2::timestamptz - interval '1 day'`,
        [userId, now],
      );
      if (n[0]!.n >= MAX_PHOTOS_PER_DAY) throw new AppError(429, 'rate_limited', `Limite de ${MAX_PHOTOS_PER_DAY} fotos por dia`);
      await writeFile(path.join(dir, fileName), jpeg, { flag: 'wx' });
      const ins = await c.query<PhotoRow>(
        `INSERT INTO stop_photos (stop_id, user_id, file_name, mime, bytes, lat, lng, kind, description, created_at)
         VALUES ($1, $2, $3, 'image/jpeg', $4, $5, $6, $7, $8, $9) RETURNING *`,
        [stopId, userId, fileName, jpeg.length, body.lat ?? null, body.lng ?? null, body.kind, body.description ?? null, now],
      );
      let rep: { id: string; protocol: string } | null = null;
      // RF41 — ponto danificado vira também uma denúncia (categoria "stop") com a foto anexada
      if (body.kind === 'damage') {
        const line = (net.linesByStop.get(stopId) ?? []).find((l) => l.status === 'active') ?? net.linesByStop.get(stopId)?.[0];
        if (line) {
          const seq = await c.query<{ n: number }>("SELECT nextval('report_protocol_seq')::int AS n");
          const protocol = `DEN-${now.getUTCFullYear()}-${String(seq.rows[0]!.n).padStart(6, '0')}`;
          const rr = await c.query<{ id: string; protocol: string }>(
            `INSERT INTO reports (protocol, user_id, line_id, stop_id, category, description, photo_id, created_at)
             VALUES ($1, $2, $3, $4, 'stop', $5, $6, $7) RETURNING id, protocol`,
            [protocol, userId, line.id, stopId, body.description, ins.rows[0]!.id, now],
          );
          rep = rr.rows[0]!;
        }
      }
      return { photo: ins.rows[0]!, report: rep };
    });
    await notify(db, push, {
      userId,
      type: report ? 'report' : 'system',
      title: report ? 'Denúncia registrada' : 'Foto enviada',
      body: report
        ? `Recebemos a foto do problema em ${stop.name}. Protocolo ${report.protocol}.`
        : `Sua foto de ${stop.name} foi enviada e aparece para todos depois de aprovada.`,
      stopId,
      data: { photoId: photo.id, ...(report ? { reportId: report.id, protocol: report.protocol } : {}) },
      dedupeKey: `photo:${photo.id}`,
      at: now,
    });
    res.status(201).json({ data: { ...photoDto(photo, userId), report } });
  });

  // Arquivo: só aprovada, ou do próprio autor, ou para admin. Nome validado (sem "../")
  r.get('/media/:file', async (req, res) => {
    const file = String(req.params.file);
    if (!FILE_RE.test(file)) throw notFound('Arquivo');
    const { rows } = await db.query<PhotoRow>('SELECT * FROM stop_photos WHERE file_name = $1', [file]);
    const p = rows[0];
    const u = req.user;
    if (!p || !(p.status === 'approved' || (u && (u.id === p.user_id || u.role === 'admin')))) throw notFound('Arquivo');
    const buf = await readFile(path.join(dir, file)).catch(() => null);
    if (!buf) throw notFound('Arquivo');
    res
      .set({
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': p.status === 'approved' ? 'public, max-age=86400' : 'private, no-store',
        'Content-Disposition': 'inline',
      })
      .send(buf);
  });

  return r;
}
