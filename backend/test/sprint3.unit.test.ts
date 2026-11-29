import { randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { Queryable } from '../src/db/pool.js';
import { audit, clientIp } from '../src/lib/audit.js';
import { decryptSecret, encryptSecret } from '../src/lib/secret-box.js';
import {
  base32Decode,
  base32Encode,
  generateSecret,
  hotp,
  otpauthUrl,
  stepOf,
  TOTP_STEP_S,
  verifyTotp,
} from '../src/lib/totp.js';
import { deviceLabel } from '../src/modules/auth/sessions.js';
import { cardNumber, hashCard, maskCard } from '../src/modules/cards/routes.js';
import {
  CAR_PARKING_CENTS,
  CAR_PARKING_MIN,
  itineraryCost,
  savingsVsCar,
  TRANSFER_WINDOW_MIN,
  type FareZone,
} from '../src/modules/fares/fares.js';
import { levelFor } from '../src/modules/gamification/rules.js';
import { sniffImage } from '../src/modules/media/photos.js';
import { inWindow } from '../src/modules/realtime/monitor.js';
import type { Network } from '../src/modules/transit/network.js';

// Segredo das RFC 4226/6238: "12345678901234567890" em ASCII
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

describe('US55 — TOTP (RFC 4226 / RFC 6238)', () => {
  it('codifica e decodifica base32 (ida e volta)', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    for (const len of [1, 5, 7, 10, 20, 33]) {
      const buf = randomBytes(len);
      expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
    }
    // aceita minúsculas, espaços e padding
    expect(base32Decode('gezd gnbv====').toString('hex')).toBe(base32Decode('GEZDGNBV').toString('hex'));
  });

  it('recusa base32 com caractere inválido', () => {
    expect(() => base32Decode('ABC1')).toThrow('base32 inválido');
  });

  it('gera segredos de 160 bits em base32', () => {
    const s = generateSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(s)).toHaveLength(20);
    expect(generateSecret()).not.toBe(s);
  });

  it('HOTP bate com os vetores da RFC 4226', () => {
    const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
    expected.forEach((code, counter) => expect(hotp(RFC_SECRET, counter)).toBe(code));
  });

  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('TOTP no instante %i s bate com a RFC 6238 (6 dígitos finais)', (t, code) => {
    const at = new Date(t * 1000);
    expect(hotp(RFC_SECRET, stepOf(at))).toBe(code);
    expect(verifyTotp(RFC_SECRET, code, at)).toBe(stepOf(at));
  });

  it('aceita o passo anterior e o seguinte (relógio desajustado), mas não ±2', () => {
    const at = new Date('2026-09-21T12:00:10Z');
    const s = stepOf(at);
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, s - 1), at)).toBe(s - 1);
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, s + 1), at)).toBe(s + 1);
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, s - 2), at)).toBeNull();
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, s + 2), at)).toBeNull();
  });

  it('recusa passo já usado (replay) e formato inválido', () => {
    const at = new Date('2026-09-21T12:00:10Z');
    const s = stepOf(at);
    const code = hotp(RFC_SECRET, s);
    expect(verifyTotp(RFC_SECRET, code, at, s)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code, at, s - 1)).toBe(s);
    expect(verifyTotp(RFC_SECRET, '12345', at)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef', at)).toBeNull();
    expect(verifyTotp(RFC_SECRET, '1234567', at)).toBeNull();
  });

  it('monta a URL otpauth para o app autenticador', () => {
    const url = otpauthUrl('ana+teste@email.com', 'ABC');
    expect(url).toBe(
      `otpauth://totp/Mobilidade%20Urbana:ana%2Bteste%40email.com?secret=ABC&issuer=Mobilidade%20Urbana&algorithm=SHA1&digits=6&period=${TOTP_STEP_S}`,
    );
  });
});

describe('US55 — secret-box (AES-256-GCM)', () => {
  const key = randomBytes(32).toString('base64');

  it('cifra e decifra (ida e volta), com IV diferente a cada vez', () => {
    const a = encryptSecret('JBSWY3DPEHPK3PXP', key);
    const b = encryptSecret('JBSWY3DPEHPK3PXP', key);
    expect(a).not.toBe(b);
    expect(a.split('.')).toHaveLength(3);
    expect(a).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(a, key)).toBe('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(b, key)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('detecta adulteração do texto cifrado ou da tag', () => {
    const boxed = encryptSecret('segredo-importante', key);
    const [iv, tag, enc] = boxed.split('.') as [string, string, string];
    const flip = (b64: string) => {
      const buf = Buffer.from(b64, 'base64');
      buf[0] = buf[0]! ^ 1;
      return buf.toString('base64');
    };
    expect(() => decryptSecret([iv, tag, flip(enc)].join('.'), key)).toThrow();
    expect(() => decryptSecret([iv, flip(tag), enc].join('.'), key)).toThrow();
    expect(() => decryptSecret([flip(iv), tag, enc].join('.'), key)).toThrow();
  });

  it('recusa chave errada e formato inválido', () => {
    const boxed = encryptSecret('x', key);
    expect(() => decryptSecret(boxed, randomBytes(32).toString('base64'))).toThrow();
    expect(() => decryptSecret('somente-uma-parte', key)).toThrow('segredo cifrado inválido');
  });
});

describe('RF63 — auditoria sem dados sensíveis', () => {
  function fakeDb() {
    const calls: unknown[][] = [];
    const db = { query: vi.fn(async (_sql: string, params: unknown[]) => void calls.push(params)) } as unknown as Queryable;
    return { db, calls };
  }

  it('omite senhas, tokens, segredos, códigos e números de cartão (inclusive aninhados)', async () => {
    const { db, calls } = fakeDb();
    await audit(db, {
      actorId: 'u1',
      action: 'teste',
      entity: 'user',
      entityId: 42,
      ip: '10.0.0.1',
      details: {
        password: 'Senha@123',
        newPassword: 'x',
        accessToken: 'abc',
        mfaSecret: 'S',
        code: '123456',
        recoveryCode: 'aaaaa-bbbbb',
        number: '1234567890',
        cardNumber: '999',
        passwordHash: 'h',
        totpStep: 1,
        amountCents: 1500,
        nested: { senha: 'x', label: 'ok', list: [{ token: 't', name: 'Ana' }] },
        zipCode: '12345',
      },
    });
    const [actor, action, entity, entityId, details, ip] = calls[0]!;
    expect([actor, action, entity, entityId, ip]).toEqual(['u1', 'teste', 'user', '42', '10.0.0.1']);
    const parsed = JSON.parse(details as string);
    expect(parsed).toEqual({
      password: '[omitido]',
      newPassword: '[omitido]',
      accessToken: '[omitido]',
      mfaSecret: '[omitido]',
      code: '[omitido]',
      recoveryCode: '[omitido]',
      number: '[omitido]',
      cardNumber: '[omitido]',
      passwordHash: '[omitido]',
      totpStep: '[omitido]',
      amountCents: 1500,
      nested: { senha: '[omitido]', label: 'ok', list: [{ token: '[omitido]', name: 'Ana' }] },
      // "code" só é omitido como chave exata
      zipCode: '12345',
    });
    expect(details).not.toMatch(/Senha@123|123456|1234567890|aaaaa/);
  });

  it('sem detalhes grava objeto vazio e entityId nulo', async () => {
    const { db, calls } = fakeDb();
    await audit(db, { actorId: null, action: 'a', entity: 'e' });
    expect(calls[0]).toEqual([null, 'a', 'e', null, '{}', null]);
  });

  it('limita profundidade e tamanho de listas', async () => {
    const { db, calls } = fakeDb();
    const deep = { a: { b: { c: { d: { e: { password: 'x' } } } } } };
    await audit(db, { actorId: null, action: 'a', entity: 'e', details: { deep, list: Array.from({ length: 80 }, (_, i) => i) } });
    const parsed = JSON.parse(calls[0]![4] as string);
    expect(parsed.list).toHaveLength(50);
    // abaixo do limite de profundidade o objeto segue como está
    expect(parsed.deep.a.b.c.d).toEqual({ e: { password: 'x' } });
  });

  it('falha ao gravar não derruba a requisição: vai para o log', async () => {
    const db = { query: vi.fn().mockRejectedValue(new Error('banco fora')) } as unknown as Queryable;
    const logger = { error: vi.fn() };
    await expect(audit(db, { actorId: null, action: 'x', entity: 'y' }, logger as never)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ action: 'x' }), 'falha ao gravar auditoria');
    await expect(audit(db, { actorId: null, action: 'x', entity: 'y' })).resolves.toBeUndefined();
  });

  it('clientIp devolve o IP da requisição ou null', () => {
    expect(clientIp({ ip: '1.2.3.4' } as Request)).toBe('1.2.3.4');
    expect(clientIp({} as Request)).toBeNull();
  });
});

describe('A-03 — rótulo do aparelho', () => {
  const req = (headers: Record<string, string>) => ({ headers }) as unknown as Request;
  it.each([
    ['Mozilla/5.0 (Linux; Android 14) AppleWebKit Chrome/120.0 Mobile Safari/537.36', 'Android · Chrome'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit Version/17.0 Safari/604.1', 'iPhone · Safari'],
    ['Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537 Edg/120.0', 'Windows · Edge'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0; rv:120.0) Gecko Firefox/120.0', 'Mac · Firefox'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'Linux'],
    ['okhttp/4.9.2', 'App'],
    ['', 'Aparelho'],
  ])('%s → %s', (ua, label) => {
    expect(deviceLabel(req({ 'user-agent': ua }))).toBe(label);
  });

  it('usa X-Device-Label limpando caracteres estranhos e limitando o tamanho', () => {
    expect(deviceLabel(req({ 'x-device-label': ' Moto G <script> ' }))).toBe('Moto G script');
    expect(deviceLabel(req({ 'x-device-label': '<>!!' }))).toBe('Aparelho');
    expect(deviceLabel(req({ 'x-device-label': 'a'.repeat(100) }))).toHaveLength(60);
  });
});

describe('US41/RF77 — tarifa e economia', () => {
  const zones: FareZone[] = [
    { id: 1, code: 'A', name: 'A', fareCents: 500 },
    { id: 2, code: 'B', name: 'B', fareCents: 590 },
    { id: 3, code: 'C', name: 'C', fareCents: 710 },
  ];
  const net = {
    stops: new Map([
      [10, { id: 10, zoneId: 1 }],
      [11, { id: 11, zoneId: 3 }],
      [12, { id: 12, zoneId: null }],
    ]),
  } as unknown as Network;
  const bus = (from: number, to: number) => ({ type: 'bus', from: { id: from }, to: { id: to } });
  type It = Parameters<typeof itineraryCost>[2];

  it('cobra a maior zona do embarque/desembarque e integra baldeações em 2 h', () => {
    expect(itineraryCost(net, zones, { legs: [bus(10, 10)], durationMin: 30 } as unknown as It)).toBe(500);
    expect(itineraryCost(net, zones, { legs: [bus(10, 11)], durationMin: 30 } as unknown as It)).toBe(710);
    expect(itineraryCost(net, zones, { legs: [bus(10, 10), { type: 'walk' }, bus(10, 10)], durationMin: 90 } as unknown as It)).toBe(500);
  });

  it('viagem só a pé custa zero; viagem longa paga por bloco de 2 h', () => {
    expect(itineraryCost(net, zones, { legs: [{ type: 'walk' }], durationMin: 20 } as unknown as It)).toBe(0);
    expect(itineraryCost(net, zones, { legs: [bus(10, 10)], durationMin: TRANSFER_WINDOW_MIN * 2 + 1 } as unknown as It)).toBe(1500);
  });

  it('parada sem zona usa "minha zona" ou a tarifa mais barata', () => {
    expect(itineraryCost(net, zones, { legs: [bus(12, 12)], durationMin: 10 } as unknown as It)).toBe(500);
    expect(itineraryCost(net, zones, { legs: [bus(12, 12)], durationMin: 10 } as unknown as It, 2)).toBe(590);
    expect(itineraryCost(net, zones, { legs: [bus(12, 12)], durationMin: 10 } as unknown as It, 99)).toBe(500);
    expect(itineraryCost(net, [], { legs: [bus(10, 11)], durationMin: 10 } as unknown as It)).toBe(0);
  });

  it('economia em relação ao carro: dinheiro e minutos, nunca negativa', () => {
    const r = savingsVsCar([{ distanceM: 10_000, durationMin: 20, fareCents: 500 }]);
    expect(r).toEqual({ moneyCents: 900 + CAR_PARKING_CENTS - 500, minutes: 24 + CAR_PARKING_MIN - 20, trips: 1 });
    expect(savingsVsCar([{ distanceM: 100, durationMin: 120, fareCents: 5000 }])).toEqual({ moneyCents: 0, minutes: 0, trips: 1 });
    expect(savingsVsCar([])).toEqual({ moneyCents: 0, minutes: 0, trips: 0 });
  });
});

describe('Regras auxiliares da Sprint 3', () => {
  it('US57 — nível pelos pontos', () => {
    expect(levelFor(0)).toEqual({ level: 'Iniciante', nextLevel: 'Colaborador', pointsToNext: 50 });
    expect(levelFor(50)).toEqual({ level: 'Colaborador', nextLevel: 'Parceiro', pointsToNext: 100 });
    expect(levelFor(399)).toEqual({ level: 'Parceiro', nextLevel: 'Embaixador', pointsToNext: 1 });
    expect(levelFor(1000)).toEqual({ level: 'Embaixador', nextLevel: null, pointsToNext: 0 });
  });

  it('US48 — identifica o tipo da imagem pelo conteúdo', () => {
    expect(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'ascii'))).toBe('image/webp');
    expect(sniffImage(Buffer.from('GIF89a........'))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
  });

  it('US49 — número do cartão: normaliza, mascara e gera HMAC estável', () => {
    expect(cardNumber.parse('1234 5678-9012.3456')).toBe('1234567890123456');
    expect(cardNumber.safeParse('1234').success).toBe(false);
    expect(cardNumber.safeParse('1234abcd5678').success).toBe(false);
    expect(maskCard('1234567890123456')).toBe('•••• 3456');
    const h = hashCard('chave-de-teste-123', '1234567890');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashCard('chave-de-teste-123', '1234567890')).toBe(h);
    expect(hashCard('outra-chave-de-teste', '1234567890')).not.toBe(h);
  });

  it('US18 — janela de horário do alerta (inclusive virando a meia-noite)', () => {
    expect(inWindow(600, null, null)).toBe(true);
    expect(inWindow(600, '09:00', '11:00')).toBe(true);
    expect(inWindow(660, '09:00', '11:00')).toBe(false);
    expect(inWindow(23 * 60, '22:00', '02:00')).toBe(true);
    expect(inWindow(60, '22:00', '02:00')).toBe(true);
    expect(inWindow(12 * 60, '22:00', '02:00')).toBe(false);
  });
});
