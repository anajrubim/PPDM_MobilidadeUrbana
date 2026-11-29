import { createHmac } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { MAX_CARDS, RECHARGE_MAX_CENTS, RECHARGE_MIN_CENTS } from '../src/modules/cards/routes.js';
import { auth, registerAndLogin, useTestApp } from './helpers.js';

const ctx = useTestApp();
const api = () => request(ctx.app);
const NUMBER = '1234 5678 9012 3456';
const DIGITS = '1234567890123456';

async function addCard(token: string, body: Record<string, unknown> = { number: NUMBER, label: 'Bilhete Único' }) {
  const res = await api().post('/api/v1/me/cards').set(auth(token)).send(body).expect(201);
  return res.body.data as { id: string; label: string; numberMasked: string; balanceCents: number };
}

describe('US49 — cartões de transporte', () => {
  it('salva com número mascarado e saldo simulado zerado', async () => {
    const { token } = await registerAndLogin(ctx);
    const card = await addCard(token);
    expect(card).toEqual({
      id: expect.any(String),
      label: 'Bilhete Único',
      numberMasked: '•••• 3456',
      balanceCents: 0,
      createdAt: expect.any(String),
      simulated: true,
    });
    const list = await api().get('/api/v1/me/cards').set(auth(token)).expect(200);
    expect(list.body.data).toEqual([card]);
  });

  it('no banco fica só o HMAC e os 4 últimos dígitos (nunca o número inteiro)', async () => {
    const { token, id } = await registerAndLogin(ctx);
    await addCard(token);
    const { rows } = await ctx.deps.db.query('SELECT * FROM transport_cards WHERE user_id = $1', [id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].number_hash).toBe(createHmac('sha256', ctx.deps.config.CARD_HASH_KEY).update(DIGITS).digest('hex'));
    expect(rows[0].number_masked).toBe('•••• 3456');
    expect(JSON.stringify(rows[0])).not.toContain(DIGITS);
    expect(JSON.stringify(rows[0])).not.toContain('12345678');
    // nem na auditoria
    const audit = await ctx.deps.db.query("SELECT details FROM audit_log WHERE action = 'card.added'");
    expect(JSON.stringify(audit.rows)).not.toContain(DIGITS);
  });

  it('rótulo padrão "Meu cartão" quando não informado ou vazio', async () => {
    const { token } = await registerAndLogin(ctx);
    expect((await addCard(token, { number: '11112222' })).label).toBe('Meu cartão');
    expect((await addCard(token, { number: '11113333', label: '   ' })).label).toBe('Meu cartão');
    expect((await addCard(token, { number: '11114444', label: null })).label).toBe('Meu cartão');
  });

  it('valida o número e o rótulo', async () => {
    const { token } = await registerAndLogin(ctx);
    for (const number of ['1234567', '1'.repeat(21), '1234abcd5678', '', 12345678]) {
      await api().post('/api/v1/me/cards').set(auth(token)).send({ number }).expect(422);
    }
    await api()
      .post('/api/v1/me/cards')
      .set(auth(token))
      .send({ number: '12345678', label: 'x'.repeat(41) })
      .expect(422);
  });

  it('não salva o mesmo cartão duas vezes (mesmo com outra formatação), mas outra pessoa pode', async () => {
    const { token } = await registerAndLogin(ctx);
    await addCard(token);
    const dup = await api().post('/api/v1/me/cards').set(auth(token)).send({ number: '1234-5678-9012-3456' }).expect(409);
    expect(dup.body.error.code).toBe('card_exists');
    const other = await registerAndLogin(ctx, { email: 'b@email.com' });
    await addCard(other.token);
  });

  it(`no máximo ${MAX_CARDS} cartões`, async () => {
    const { token } = await registerAndLogin(ctx);
    for (let i = 0; i < MAX_CARDS; i++) await addCard(token, { number: `9000000${i}` });
    const res = await api().post('/api/v1/me/cards').set(auth(token)).send({ number: '90000099' }).expect(409);
    expect(res.body.error.code).toBe('too_many_cards');
  });

  it('recarga simulada soma ao saldo dentro dos limites', async () => {
    const { token } = await registerAndLogin(ctx);
    const card = await addCard(token);
    await api().post(`/api/v1/me/cards/${card.id}/recharge`).set(auth(token)).send({ amountCents: RECHARGE_MIN_CENTS }).expect(200);
    const res = await api()
      .post(`/api/v1/me/cards/${card.id}/recharge`)
      .set(auth(token))
      .send({ amountCents: RECHARGE_MAX_CENTS })
      .expect(200);
    expect(res.body.data.balanceCents).toBe(RECHARGE_MIN_CENTS + RECHARGE_MAX_CENTS);
    const detail = await api().get(`/api/v1/me/cards/${card.id}`).set(auth(token)).expect(200);
    expect(detail.body.data.balanceCents).toBe(RECHARGE_MIN_CENTS + RECHARGE_MAX_CENTS);
    const audit = await ctx.deps.db.query<{ details: { amountCents: number } }>(
      "SELECT details FROM audit_log WHERE action = 'card.recharged_simulated' ORDER BY id",
    );
    expect(audit.rows.map((r) => r.details.amountCents)).toEqual([RECHARGE_MIN_CENTS, RECHARGE_MAX_CENTS]);
  });

  it('recusa valores fora do permitido', async () => {
    const { token } = await registerAndLogin(ctx);
    const card = await addCard(token);
    for (const amountCents of [RECHARGE_MIN_CENTS - 1, RECHARGE_MAX_CENTS + 1, 1500.5, '2000', -1000]) {
      await api().post(`/api/v1/me/cards/${card.id}/recharge`).set(auth(token)).send({ amountCents }).expect(422);
    }
    const min = await api().post(`/api/v1/me/cards/${card.id}/recharge`).set(auth(token)).send({ amountCents: 500 }).expect(422);
    expect(min.body.error.details[0].message).toMatch(/mínima/);
  });

  it('apaga o cartão; depois some do detalhe e da lista', async () => {
    const { token } = await registerAndLogin(ctx);
    const card = await addCard(token);
    await api().delete(`/api/v1/me/cards/${card.id}`).set(auth(token)).expect(204);
    await api().get(`/api/v1/me/cards/${card.id}`).set(auth(token)).expect(404);
    await api().delete(`/api/v1/me/cards/${card.id}`).set(auth(token)).expect(404);
    expect((await api().get('/api/v1/me/cards').set(auth(token))).body.data).toEqual([]);
    // depois de apagado pode ser salvo de novo
    await addCard(token);
  });

  it('cartão de outra pessoa → 404 em detalhe, recarga e exclusão', async () => {
    const a = await registerAndLogin(ctx);
    const b = await registerAndLogin(ctx, { email: 'b@email.com' });
    const card = await addCard(a.token);
    await api().get(`/api/v1/me/cards/${card.id}`).set(auth(b.token)).expect(404);
    await api().post(`/api/v1/me/cards/${card.id}/recharge`).set(auth(b.token)).send({ amountCents: 2000 }).expect(404);
    await api().delete(`/api/v1/me/cards/${card.id}`).set(auth(b.token)).expect(404);
    expect((await api().get('/api/v1/me/cards').set(auth(b.token))).body.data).toEqual([]);
    expect((await api().get(`/api/v1/me/cards/${card.id}`).set(auth(a.token))).body.data.balanceCents).toBe(0);
  });

  it('id inválido → 422; sem login → 401', async () => {
    const { token } = await registerAndLogin(ctx);
    await api().get('/api/v1/me/cards/123').set(auth(token)).expect(422);
    await api().post('/api/v1/me/cards/123/recharge').set(auth(token)).send({ amountCents: 2000 }).expect(422);
    await api().delete('/api/v1/me/cards/123').set(auth(token)).expect(422);
    await api().get('/api/v1/me/cards').expect(401);
  });
});
