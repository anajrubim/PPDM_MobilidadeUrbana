import { createHmac } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { audit, clientIp } from '../../lib/audit.js';
import { currentUser } from '../../lib/auth.js';
import { AppError, notFound } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { cleanText } from '../community/text.js';

/** US49 — o número inteiro do cartão nunca é guardado: só os 4 últimos dígitos e um HMAC (para impedir duplicata). */
export const MAX_CARDS = 5;
export const RECHARGE_MIN_CENTS = 1000;
export const RECHARGE_MAX_CENTS = 20000;

export const cardNumber = z
  .string()
  .transform((v) => v.replace(/[\s.-]/g, ''))
  .pipe(z.string().regex(/^\d{8,20}$/, 'O número do cartão tem de 8 a 20 dígitos'));

export const maskCard = (n: string) => `•••• ${n.slice(-4)}`;
export const hashCard = (key: string, n: string) => createHmac('sha256', key).update(n).digest('hex');

interface CardRow {
  id: string;
  label: string;
  number_masked: string;
  balance_cents: number;
  created_at: Date;
}
const dto = (c: CardRow) => ({
  id: c.id,
  label: c.label,
  numberMasked: c.number_masked,
  balanceCents: c.balance_cents,
  createdAt: c.created_at.toISOString(),
  /** D6 — saldo e recarga são simulados nesta versão */
  simulated: true,
});

export function cardRoutes(deps: Deps): Router {
  const { db, config, logger } = deps;
  const r = Router();
  const uuid = z.uuid('Id inválido');

  r.get('/cards', async (req, res) => {
    const { rows } = await db.query<CardRow>('SELECT * FROM transport_cards WHERE user_id = $1 ORDER BY created_at', [currentUser(req).id]);
    res.json({ data: rows.map(dto) });
  });

  r.post('/cards', async (req, res) => {
    const body = parse(
      z.object({
        number: cardNumber,
        label: cleanText(40)
          .nullable()
          .optional()
          .transform((v) => v || 'Meu cartão'),
      }),
      req.body,
    );
    const userId = currentUser(req).id;
    const { rows: count } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM transport_cards WHERE user_id = $1', [userId]);
    if (count[0]!.n >= MAX_CARDS) throw new AppError(409, 'too_many_cards', `Você pode salvar até ${MAX_CARDS} cartões`);
    const { rows } = await db
      .query<CardRow>(
        `INSERT INTO transport_cards (user_id, label, number_masked, number_hash, balance_cents)
         VALUES ($1, $2, $3, $4, 0) RETURNING *`,
        [userId, body.label, maskCard(body.number), hashCard(config.CARD_HASH_KEY, body.number)],
      )
      .catch((err: { code?: string }) => {
        if (err.code === '23505') throw new AppError(409, 'card_exists', 'Este cartão já está salvo');
        throw err;
      });
    void audit(db, { actorId: userId, action: 'card.added', entity: 'card', entityId: rows[0]!.id, ip: clientIp(req) }, logger);
    res.status(201).json({ data: dto(rows[0]!) });
  });

  r.get('/cards/:id', async (req, res) => {
    const { rows } = await db.query<CardRow>('SELECT * FROM transport_cards WHERE id = $1 AND user_id = $2', [
      parse(uuid, req.params.id),
      currentUser(req).id,
    ]);
    if (!rows[0]) throw notFound('Cartão');
    res.json({ data: dto(rows[0]) });
  });

  r.post('/cards/:id/recharge', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { amountCents } = parse(
      z.object({
        amountCents: z
          .number()
          .int()
          .min(RECHARGE_MIN_CENTS, 'A recarga mínima é R$ 10,00')
          .max(RECHARGE_MAX_CENTS, 'A recarga máxima é R$ 200,00'),
      }),
      req.body,
    );
    const userId = currentUser(req).id;
    const { rows } = await db.query<CardRow>(
      'UPDATE transport_cards SET balance_cents = balance_cents + $3 WHERE id = $1 AND user_id = $2 RETURNING *',
      [id, userId, amountCents],
    );
    if (!rows[0]) throw notFound('Cartão');
    void audit(
      db,
      { actorId: userId, action: 'card.recharged_simulated', entity: 'card', entityId: id, details: { amountCents }, ip: clientIp(req) },
      logger,
    );
    res.json({ data: dto(rows[0]) });
  });

  r.delete('/cards/:id', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const userId = currentUser(req).id;
    const { rowCount } = await db.query('DELETE FROM transport_cards WHERE id = $1 AND user_id = $2', [id, userId]);
    if (!rowCount) throw notFound('Cartão');
    void audit(db, { actorId: userId, action: 'card.removed', entity: 'card', entityId: id, ip: clientIp(req) }, logger);
    res.status(204).end();
  });

  return r;
}
