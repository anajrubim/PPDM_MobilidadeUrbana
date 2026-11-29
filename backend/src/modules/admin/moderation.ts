import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import sharp from 'sharp';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { notFound } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { CATEGORY_LABEL, type ReportCategory } from '../community/reports.js';
import { award } from '../gamification/rules.js';
import { notify } from '../notifications/service.js';
import { SUGGESTION_STATUS, SUGGESTION_STATUS_LABEL, suggestionDto, type SuggestionRow } from '../suggestions/routes.js';
import type { NetworkCache } from '../transit/network.js';
import { adminAudit } from './common.js';

const REPORT_STATUS = ['received', 'in_review', 'resolved', 'dismissed'] as const;
const REPORT_STATUS_LABEL = { received: 'Recebida', in_review: 'Em análise', resolved: 'Resolvida', dismissed: 'Arquivada' } as const;
const PHOTO_STATUS = ['pending', 'approved', 'rejected'] as const;

/** C-06 — moderação de denúncias, fotos e sugestões. Mudança de status notifica o autor e credita pontos (US57). */
export function adminModerationRoutes(deps: Deps, cache: NetworkCache): Router {
  const { db, clock, push, config } = deps;
  const r = Router();
  const uuid = z.uuid('Id inválido');
  const listQuery = (statuses: readonly [string, ...string[]]) =>
    z.object({
      status: z.enum(statuses).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      before: z.iso.datetime({ offset: true }).optional(),
    });

  // ---------- Denúncias ----------
  r.get('/moderation/reports', async (req, res) => {
    const q = parse(listQuery(REPORT_STATUS).extend({ category: z.string().max(20).optional() }), req.query);
    const { rows } = await db.query<{
      id: string;
      protocol: string;
      line_id: number;
      stop_id: number | null;
      category: ReportCategory;
      description: string | null;
      status: (typeof REPORT_STATUS)[number];
      created_at: Date;
      author: string | null;
      supporters: number;
      photo_id: string | null;
    }>(
      `SELECT r.*, u.name AS author, (SELECT count(*)::int FROM report_supports s WHERE s.report_id = r.id) AS supporters
         FROM reports r LEFT JOIN users u ON u.id = r.user_id
        WHERE ($1::text IS NULL OR r.status = $1) AND ($2::text IS NULL OR r.category = $2) AND ($3::timestamptz IS NULL OR r.created_at < $3)
        ORDER BY r.created_at DESC LIMIT $4`,
      [q.status ?? null, q.category ?? null, q.before ?? null, q.limit],
    );
    const net = await cache.get();
    res.json({
      data: rows.map((x) => {
        const line = net.lineById.get(x.line_id);
        const stop = x.stop_id ? net.stops.get(x.stop_id) : undefined;
        return {
          id: x.id,
          protocol: x.protocol,
          line: line ? { id: line.id, code: line.code, name: line.name, color: line.color } : null,
          stop: stop ? { id: stop.id, name: stop.name } : null,
          category: x.category,
          categoryLabel: CATEGORY_LABEL[x.category],
          description: x.description,
          status: x.status,
          statusLabel: REPORT_STATUS_LABEL[x.status],
          author: x.author,
          people: 1 + x.supporters,
          photoId: x.photo_id,
          createdAt: x.created_at.toISOString(),
        };
      }),
    });
  });

  r.patch('/moderation/reports/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { status } = parse(z.object({ status: z.enum(REPORT_STATUS) }), req.body);
    const { rows } = await db.query<{ user_id: string; protocol: string; line_id: number; prev: string }>(
      `UPDATE reports r SET status = $2 FROM (SELECT id, status AS prev FROM reports WHERE id = $1 FOR UPDATE) old
        WHERE r.id = old.id RETURNING r.user_id, r.protocol, r.line_id, old.prev`,
      [id, status],
    );
    const row = rows[0];
    if (!row) throw notFound('Denúncia');
    const now = clock();
    if (row.prev !== status) {
      await notify(db, push, {
        userId: row.user_id,
        type: 'report',
        title: `Denúncia ${REPORT_STATUS_LABEL[status].toLowerCase()}`,
        body: `Sua denúncia ${row.protocol} agora está: ${REPORT_STATUS_LABEL[status]}.`,
        lineId: row.line_id,
        data: { reportId: id, protocol: row.protocol, status },
        dedupeKey: `report-status:${id}:${status}`,
        at: now,
      });
    }
    const points =
      status === 'resolved' ? await award(db, push, { userId: row.user_id, reason: 'report_resolved', refId: id, at: now }) : 0;
    await adminAudit(deps, req, 'report.status_changed', 'report', id, { from: row.prev, to: status });
    res.json({ data: { id, status, pointsAwarded: points } });
  });

  // ---------- Fotos ----------
  r.get('/moderation/photos', async (req, res) => {
    const q = parse(listQuery(PHOTO_STATUS), req.query);
    const { rows } = await db.query<{
      id: string;
      stop_id: number;
      file_name: string;
      kind: string;
      description: string | null;
      status: string;
      created_at: Date;
      author: string | null;
      lat: number | null;
      lng: number | null;
    }>(
      `SELECT p.*, u.name AS author FROM stop_photos p LEFT JOIN users u ON u.id = p.user_id
        WHERE ($1::text IS NULL OR p.status = $1) AND ($2::timestamptz IS NULL OR p.created_at < $2)
        ORDER BY p.created_at DESC LIMIT $3`,
      [q.status ?? null, q.before ?? null, q.limit],
    );
    const net = await cache.get();
    const dir = path.resolve(config.UPLOAD_DIR);
    // Miniatura embutida (data URL): o navegador do painel não envia o token em <img>
    const items = await Promise.all(
      rows.map(async (p) => {
        const buf = await readFile(path.join(dir, p.file_name)).catch(() => null);
        const thumb = buf
          ? await sharp(buf)
              .resize({ width: 480, height: 480, fit: 'inside' })
              .jpeg({ quality: 70 })
              .toBuffer()
              .catch(() => null)
          : null;
        const stop = net.stops.get(p.stop_id);
        return {
          id: p.id,
          stop: stop ? { id: stop.id, code: stop.code, name: stop.name } : { id: p.stop_id, code: '?', name: '' },
          kind: p.kind,
          description: p.description,
          status: p.status,
          author: p.author,
          lat: p.lat,
          lng: p.lng,
          imageDataUrl: thumb ? `data:image/jpeg;base64,${thumb.toString('base64')}` : null,
          createdAt: p.created_at.toISOString(),
        };
      }),
    );
    res.json({ data: items });
  });

  r.patch('/moderation/photos/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { status } = parse(z.object({ status: z.enum(PHOTO_STATUS) }), req.body);
    const { rows } = await db.query<{ user_id: string | null; stop_id: number; prev: string }>(
      `UPDATE stop_photos p SET status = $2 FROM (SELECT id, status AS prev FROM stop_photos WHERE id = $1 FOR UPDATE) old
        WHERE p.id = old.id RETURNING p.user_id, p.stop_id, old.prev`,
      [id, status],
    );
    const row = rows[0];
    if (!row) throw notFound('Foto');
    const now = clock();
    let points = 0;
    if (row.user_id && row.prev !== status && status !== 'pending') {
      const stop = (await cache.get()).stops.get(row.stop_id);
      await notify(db, push, {
        userId: row.user_id,
        type: 'system',
        title: status === 'approved' ? 'Foto aprovada' : 'Foto não aprovada',
        body:
          status === 'approved'
            ? `Sua foto de ${stop?.name ?? 'um ponto'} já aparece para todos.`
            : `Sua foto de ${stop?.name ?? 'um ponto'} não foi aprovada.`,
        stopId: row.stop_id,
        data: { photoId: id, status },
        dedupeKey: `photo-status:${id}:${status}`,
        at: now,
      });
      if (status === 'approved') points = await award(db, push, { userId: row.user_id, reason: 'photo_approved', refId: id, at: now });
    }
    await adminAudit(deps, req, 'photo.status_changed', 'stop_photo', id, { from: row.prev, to: status });
    res.json({ data: { id, status, pointsAwarded: points } });
  });

  // ---------- Sugestões ----------
  r.get('/moderation/suggestions', async (req, res) => {
    const q = parse(listQuery(SUGGESTION_STATUS), req.query);
    const { rows } = await db.query<SuggestionRow & { author: string | null }>(
      `SELECT s.*, u.name AS author FROM suggestions s LEFT JOIN users u ON u.id = s.user_id
        WHERE ($1::text IS NULL OR s.status = $1) AND ($2::timestamptz IS NULL OR s.created_at < $2)
        ORDER BY s.created_at DESC LIMIT $3`,
      [q.status ?? null, q.before ?? null, q.limit],
    );
    res.json({ data: rows.map((s) => ({ ...suggestionDto(s), author: s.author })) });
  });

  r.patch('/moderation/suggestions/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { status } = parse(z.object({ status: z.enum(SUGGESTION_STATUS) }), req.body);
    const { rows } = await db.query<{ user_id: string | null; protocol: string; prev: string }>(
      `UPDATE suggestions s SET status = $2 FROM (SELECT id, status AS prev FROM suggestions WHERE id = $1 FOR UPDATE) old
        WHERE s.id = old.id RETURNING s.user_id, s.protocol, old.prev`,
      [id, status],
    );
    const row = rows[0];
    if (!row) throw notFound('Sugestão');
    const now = clock();
    let points = 0;
    if (row.user_id && row.prev !== status) {
      await notify(db, push, {
        userId: row.user_id,
        type: 'system',
        title: `Sugestão ${SUGGESTION_STATUS_LABEL[status].toLowerCase()}`,
        body: `Sua sugestão ${row.protocol} agora está: ${SUGGESTION_STATUS_LABEL[status]}.`,
        data: { kind: 'suggestion', suggestionId: id, status },
        dedupeKey: `suggestion-status:${id}:${status}`,
        at: now,
      });
      if (status === 'done') points = await award(db, push, { userId: row.user_id, reason: 'suggestion_done', refId: id, at: now });
    }
    await adminAudit(deps, req, 'suggestion.status_changed', 'suggestion', id, { from: row.prev, to: status });
    res.json({ data: { id, status, pointsAwarded: points } });
  });

  // ---------- Auditoria (RF63, C-08) ----------
  r.get('/audit', async (req, res) => {
    const q = parse(
      z.object({
        actor: z.string().max(100).optional(),
        action: z.string().max(60).optional(),
        from: z.iso.date().optional(),
        to: z.iso.date().optional(),
        before: z.coerce.number().int().positive().optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
      req.query,
    );
    const where: string[] = [];
    const params: unknown[] = [];
    // Escapa os curingas do LIKE (as ações têm "_", ex.: fare_zone, status_changed): o texto vale literalmente
    const literal = (t: string) => t.replace(/[\\%_]/g, (c) => `\\${c}`);
    if (q.actor) where.push(`(u.email ILIKE $${params.push(`%${literal(q.actor)}%`)} OR u.name ILIKE $${params.length})`);
    if (q.action) where.push(`a.action LIKE $${params.push(`${literal(q.action)}%`)}`);
    if (q.from) where.push(`a.created_at >= ($${params.push(q.from)}::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`);
    if (q.to) where.push(`a.created_at < ($${params.push(q.to)}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'`);
    if (q.before) where.push(`a.id < $${params.push(q.before)}`);
    const { rows } = await db.query<{
      id: number;
      action: string;
      entity: string;
      entity_id: string | null;
      details: unknown;
      ip: string | null;
      created_at: Date;
      name: string | null;
      email: string | null;
    }>(
      `SELECT a.*, u.name, u.email FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.id DESC LIMIT $${params.push(q.limit + 1)}`,
      params,
    );
    const more = rows.length > q.limit;
    const items = rows.slice(0, q.limit);
    res.json({
      data: items.map((a) => ({
        id: a.id,
        action: a.action,
        entity: a.entity,
        entityId: a.entity_id,
        details: a.details,
        ip: a.ip,
        actor: a.email ? { name: a.name, email: a.email } : null,
        createdAt: a.created_at.toISOString(),
      })),
      meta: { nextBefore: more ? items.at(-1)!.id : null },
    });
  });

  return r;
}
