import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { withTransaction } from '../../db/pool.js';
import { currentUser } from '../../lib/auth.js';
import { AppError } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { cleanText } from '../community/text.js';
import { notify } from '../notifications/service.js';

/** RF42/RF43 — sugestões de melhoria com protocolo SUG-AAAA-NNNNN. */
export const SUGGESTION_CATEGORIES = ['app', 'line', 'stop', 'other'] as const;
export const SUGGESTION_STATUS = ['received', 'in_review', 'done', 'dismissed'] as const;
export const SUGGESTION_CATEGORY_LABEL = { app: 'Aplicativo', line: 'Linha', stop: 'Ponto de parada', other: 'Outro' } as const;
export const SUGGESTION_STATUS_LABEL = {
  received: 'Recebida',
  in_review: 'Em análise',
  done: 'Implementada',
  dismissed: 'Arquivada',
} as const;
export const MAX_SUGGESTIONS_PER_DAY = 10;

export interface SuggestionRow {
  id: string;
  user_id: string | null;
  protocol: string;
  category: (typeof SUGGESTION_CATEGORIES)[number];
  message: string;
  status: (typeof SUGGESTION_STATUS)[number];
  created_at: Date;
}

export const suggestionDto = (s: SuggestionRow) => ({
  id: s.id,
  protocol: s.protocol,
  category: s.category,
  categoryLabel: SUGGESTION_CATEGORY_LABEL[s.category],
  message: s.message,
  status: s.status,
  statusLabel: SUGGESTION_STATUS_LABEL[s.status],
  createdAt: s.created_at.toISOString(),
});

export function suggestionRoutes(deps: Deps): Router {
  const { db, clock, push } = deps;
  const r = Router();

  r.post('/suggestions', async (req, res) => {
    const body = parse(
      z.object({
        category: z.enum(SUGGESTION_CATEGORIES, 'Escolha o assunto'),
        message: cleanText(1000).refine((v): v is string => !!v && v.length >= 10, 'Escreva pelo menos 10 caracteres'),
      }),
      req.body,
    );
    const userId = currentUser(req).id;
    const now = clock();
    const row = await withTransaction(db, async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`sug:${userId}`]);
      const { rows: n } = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM suggestions WHERE user_id = $1 AND created_at > $2::timestamptz - interval '1 day'`,
        [userId, now],
      );
      if (n[0]!.n >= MAX_SUGGESTIONS_PER_DAY) throw new AppError(429, 'rate_limited', 'Muitas sugestões hoje. Tente amanhã.');
      const seq = await c.query<{ n: number }>("SELECT nextval('suggestion_protocol_seq')::int AS n");
      const protocol = `SUG-${now.getUTCFullYear()}-${String(seq.rows[0]!.n).padStart(5, '0')}`;
      const ins = await c.query<SuggestionRow>(
        'INSERT INTO suggestions (user_id, protocol, category, message, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [userId, protocol, body.category, body.message, now],
      );
      return ins.rows[0]!;
    });
    // RF42 — confirmação na tela e no histórico de notificações
    await notify(db, push, {
      userId,
      type: 'system',
      title: 'Sugestão recebida',
      body: `Obrigado! Sua sugestão foi registrada com o protocolo ${row.protocol}.`,
      data: { kind: 'suggestion', suggestionId: row.id, protocol: row.protocol },
      dedupeKey: `suggestion:${row.id}`,
      at: now,
    });
    res.status(201).json({ data: suggestionDto(row) });
  });

  r.get('/suggestions', async (req, res) => {
    const { rows } = await db.query<SuggestionRow>('SELECT * FROM suggestions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [
      currentUser(req).id,
    ]);
    res.json({ data: rows.map(suggestionDto) });
  });

  return r;
}
