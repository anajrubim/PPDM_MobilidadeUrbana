import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import type { Queryable } from '../../db/pool.js';
import { currentUser } from '../../lib/auth.js';
import { parse } from '../../lib/http.js';
import { publicAuthor } from '../community/text.js';
import { notify } from '../notifications/service.js';
import type { PushSender } from '../notifications/push.js';

/** US57 — pontos por contribuição. */
export const POINTS = {
  report_resolved: 10,
  photo_approved: 15,
  rating: 3,
  suggestion_done: 20,
  boarding_feedback: 1,
} as const;
export type PointsReason = keyof typeof POINTS;

export const REASON_LABEL: Record<PointsReason, string> = {
  report_resolved: 'Denúncia resolvida',
  photo_approved: 'Foto aprovada',
  rating: 'Avaliação com comentário',
  suggestion_done: 'Sugestão implementada',
  boarding_feedback: 'Retorno de embarque',
};

/** Comentário mínimo para a avaliação valer pontos. */
export const RATING_MIN_CHARS = 20;
/** Feedbacks de embarque que valem pontos por dia. */
export const BOARDING_DAILY_MAX = 3;

export const LEVELS = [
  { name: 'Iniciante', min: 0 },
  { name: 'Colaborador', min: 50 },
  { name: 'Parceiro', min: 150 },
  { name: 'Embaixador', min: 400 },
] as const;

export function levelFor(points: number) {
  let idx = 0;
  for (let i = 0; i < LEVELS.length; i++) if (points >= LEVELS[i]!.min) idx = i;
  const next = LEVELS[idx + 1];
  return { level: LEVELS[idx]!.name, nextLevel: next?.name ?? null, pointsToNext: next ? next.min - points : 0 };
}

/**
 * Credita pontos uma única vez por (usuário, motivo, referência): o UNIQUE do `points_ledger` barra duplicatas
 * e `users.points` muda na mesma instrução (CTE). Devolve os pontos creditados (0 se já tinha recebido).
 */
export async function award(
  db: Queryable,
  push: PushSender | null,
  e: { userId: string; reason: PointsReason; refId: string; at: Date },
): Promise<number> {
  const pts = POINTS[e.reason];
  const { rows } = await db.query<{ points: number }>(
    `WITH ins AS (
       INSERT INTO points_ledger (user_id, reason, ref_id, points, created_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ON CONSTRAINT points_ledger_unique DO NOTHING RETURNING user_id, points
     )
     UPDATE users u SET points = u.points + ins.points FROM ins WHERE u.id = ins.user_id RETURNING ins.points`,
    [e.userId, e.reason, e.refId, pts, e.at],
  );
  if (!rows[0]) return 0;
  if (push) {
    await notify(db, push, {
      userId: e.userId,
      type: 'system',
      title: `+${pts} pontos`,
      body: `${REASON_LABEL[e.reason]}. Obrigado por ajudar a melhorar o transporte!`,
      data: { kind: 'points', reason: e.reason, points: pts },
      dedupeKey: `points:${e.reason}:${e.refId}`,
      at: e.at,
    });
  }
  return pts;
}

/** Regra da avaliação: comentário ≥ 20 caracteres, 1 vez por linha a cada 30 dias. */
export async function awardRating(
  db: Queryable,
  push: PushSender | null,
  userId: string,
  lineId: number,
  comment: string | null,
  at: Date,
) {
  if (!comment || comment.trim().length < RATING_MIN_CHARS) return 0;
  // A referência inclui o "período de 30 dias" desde a época: dentro do mesmo período não repete
  const period = Math.floor(at.getTime() / (30 * 86_400_000));
  const { rows } = await db.query(
    `SELECT 1 FROM points_ledger WHERE user_id = $1 AND reason = 'rating' AND ref_id LIKE $2 AND created_at > $3::timestamptz - interval '30 days'`,
    [userId, `line:${lineId}:%`, at],
  );
  if (rows[0]) return 0;
  return award(db, push, { userId, reason: 'rating', refId: `line:${lineId}:${period}`, at });
}

/** Regra do feedback de embarque: +1, no máximo 3 por dia (fuso de SP). */
export async function awardBoarding(db: Queryable, push: PushSender | null, userId: string, tripId: string, at: Date) {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM points_ledger WHERE user_id = $1 AND reason = 'boarding_feedback'
       AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date = ($2::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date`,
    [userId, at],
  );
  if ((rows[0]?.n ?? 0) >= BOARDING_DAILY_MAX) return 0;
  return award(db, push, { userId, reason: 'boarding_feedback', refId: `trip:${tripId}`, at });
}

/** GET /me/points e GET /ranking. */
export function gamificationRoutes(deps: Deps) {
  const { db, clock } = deps;
  const me = Router();
  const pub = Router();

  me.get('/points', async (req, res) => {
    const userId = currentUser(req).id;
    const [{ rows: u }, { rows: history }] = await Promise.all([
      db.query<{ points: number }>('SELECT points FROM users WHERE id = $1', [userId]),
      db.query<{ reason: PointsReason; points: number; created_at: Date }>(
        'SELECT reason, points, created_at FROM points_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
        [userId],
      ),
    ]);
    const points = u[0]?.points ?? 0;
    res.json({
      data: {
        points,
        ...levelFor(points),
        levels: LEVELS,
        rules: Object.entries(POINTS).map(([reason, pts]) => ({ reason, label: REASON_LABEL[reason as PointsReason], points: pts })),
        history: history.map((h) => ({
          reason: h.reason,
          label: REASON_LABEL[h.reason],
          points: h.points,
          createdAt: h.created_at.toISOString(),
        })),
      },
    });
  });

  pub.get('/ranking', async (req, res) => {
    const q = parse(z.object({ period: z.enum(['month', 'all']).default('month') }), req.query);
    const { rows } = await db.query<{ id: string; name: string; points: number }>(
      q.period === 'all'
        ? `SELECT id, name, points FROM users WHERE points > 0 ORDER BY points DESC, created_at LIMIT 20`
        : `SELECT u.id, u.name, sum(p.points)::int AS points FROM points_ledger p JOIN users u ON u.id = p.user_id
            WHERE p.created_at >= date_trunc('month', $1::timestamptz AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'
            GROUP BY u.id ORDER BY points DESC, min(p.created_at) LIMIT 20`,
      q.period === 'all' ? [] : [clock()],
    );
    res.json({
      data: rows.map((r, i) => ({
        position: i + 1,
        name: publicAuthor(r.name),
        points: r.points,
        ...levelFor(r.points),
        isMe: r.id === req.user?.id,
      })),
    });
  });

  return { me, pub };
}
