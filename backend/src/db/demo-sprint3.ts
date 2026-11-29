import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { Config } from '../config.js';
import { haversine, type LatLng } from '../lib/geo.js';
import { hashPassword } from '../lib/password.js';
import { encryptSecret } from '../lib/secret-box.js';
import { loadNetwork } from '../modules/transit/network.js';
import { DEMO_HUBS } from './demo-data.js';
import type { Db } from './pool.js';

/** Conta administrativa de demonstração (só desenvolvimento; documentada em docs/ADMIN.md). */
export const DEMO_ADMIN = {
  name: 'Administrador',
  email: 'admin@mobilidade.gov.br',
  password: 'Admin@123',
  /** Segredo TOTP fixo de demonstração: cadastre no app autenticador ou use `npm run totp` no backend. */
  totpSecret: 'MOBILIDADEURBANADEMOADMINSECRET2',
  recoveryCodes: [
    'demo1-00001',
    'demo2-00002',
    'demo3-00003',
    'demo4-00004',
    'demo5-00005',
    'demo6-00006',
    'demo7-00007',
    'demo8-00008',
    'demo9-00009',
    'demoa-0000a',
  ],
};

/** US41 — zonas tarifárias de demonstração (ADR-011). */
export const DEMO_ZONES = [
  { code: 'A', name: 'Zona A — Centro', fareCents: 500, maxKm: 2 },
  { code: 'B', name: 'Zona B — Bairros', fareCents: 590, maxKm: 4 },
  { code: 'C', name: 'Zona C — Periferia', fareCents: 710, maxKm: Infinity },
];

const CENTER: LatLng = DEMO_HUBS.TC.pos as LatLng;

/** Gerador pseudoaleatório determinístico (o seed sempre gera os mesmos dados). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const POIS: [string, string, LatLng][] = [
  ['Hospital Municipal', 'hospital', [-23.2052, -45.8896]],
  ['Hospital Regional do Vale', 'hospital', [-23.1981, -45.8771]],
  ['UPA Zona Leste', 'hospital', [-23.1942, -45.8445]],
  ['UPA Santana', 'hospital', [-23.1662, -45.8921]],
  ['Pronto-Socorro Alto da Ponte', 'hospital', [-23.1495, -45.8935]],
  ['Shopping Colinas', 'shopping', [-23.2112, -45.9101]],
  ['Shopping Centro', 'shopping', [-23.1878, -45.8858]],
  ['Shopping Vale Sul', 'shopping', [-23.2271, -45.8845]],
  ['Mercado Municipal', 'shopping', [-23.1872, -45.8831]],
  ['Feira da Vila Industrial', 'shopping', [-23.1912, -45.8672]],
  ['Colégio Estadual', 'school', [-23.2008, -45.9009]],
  ['Escola Técnica Estadual', 'school', [-23.1953, -45.8811]],
  ['Universidade do Vale', 'school', [-23.2151, -45.8992]],
  ['Faculdade de Tecnologia', 'school', [-23.1626, -45.8869]],
  ['Escola Municipal Santana', 'school', [-23.1675, -45.8949]],
  ['Instituto Federal', 'school', [-23.2205, -45.8711]],
  ['Parque da Cidade', 'park', [-23.1694, -45.8812]],
  ['Parque Vicentina Aranha', 'park', [-23.1913, -45.8909]],
  ['Parque Santos Dumont', 'park', [-23.1979, -45.8889]],
  ['Parque do Banhado', 'park', [-23.1803, -45.8912]],
  ['Parque Ribeirão Vermelho', 'park', [-23.2232, -45.8996]],
  ['Praça da Matriz', 'park', [-23.1936, -45.8934]],
  ['Farmácia Popular Centro', 'pharmacy', [-23.1868, -45.8862]],
  ['Drogaria Av. Brasil', 'pharmacy', [-23.1965, -45.8958]],
  ['Farmácia Vila Ema', 'pharmacy', [-23.2041, -45.9033]],
  ['Drogaria Satélite', 'pharmacy', [-23.2279, -45.8803]],
  ['Farmácia Zona Leste', 'pharmacy', [-23.1925, -45.8434]],
  ['Farmácia Santana', 'pharmacy', [-23.1648, -45.8915]],
  ['Terminal Central', 'terminal', [-23.1866, -45.8847]],
  ['Terminal Rodoviário', 'terminal', [-23.1993, -45.8738]],
  ['Terminal Santana', 'terminal', [-23.1652, -45.8901]],
  ['Terminal Zona Leste', 'terminal', [-23.1933, -45.8424]],
  ['Aeroporto', 'terminal', [-23.2287, -45.8684]],
  ['Prefeitura', 'other', [-23.1889, -45.8851]],
  ['Poupatempo', 'other', [-23.1901, -45.8822]],
  ['Biblioteca Municipal', 'other', [-23.1918, -45.8879]],
  ['Teatro Municipal', 'other', [-23.1926, -45.8897]],
  ['Estádio Martins Pereira', 'other', [-23.1957, -45.8741]],
  ['Centro Poliesportivo', 'other', [-23.2101, -45.8945]],
  ['Fórum', 'other', [-23.1909, -45.8838]],
];

/**
 * Dados de demonstração da Sprint 3 (idempotente): zonas e tarifas, admin com 2FA, lugares de interesse,
 * eventos de uso dos últimos 30 dias (gráficos do painel), sugestões, pontos e uma foto pendente.
 */
export async function seedSprint3(db: Db, config: Config, demoEmail: string): Promise<void> {
  // ---------- Zonas (US41) ----------
  for (const z of DEMO_ZONES) {
    await db.query('INSERT INTO fare_zones (code, name, fare_cents) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING', [
      z.code,
      z.name,
      z.fareCents,
    ]);
  }
  const { rows: zones } = await db.query<{ id: number; code: string }>('SELECT id, code FROM fare_zones');
  const zoneId = new Map(zones.map((z) => [z.code, z.id]));
  const { rows: stops } = await db.query<{ id: number; lat: number; lng: number }>('SELECT id, lat, lng FROM stops WHERE zone_id IS NULL');
  for (const s of stops) {
    const km = haversine(CENTER, [s.lat, s.lng]) / 1000;
    const z = DEMO_ZONES.find((x) => km <= x.maxKm)!;
    await db.query('UPDATE stops SET zone_id = $2 WHERE id = $1', [s.id, zoneId.get(z.code)]);
  }

  // ---------- Admin com 2FA (US32, US55) ----------
  const admin = await db.query<{ id: string }>(
    `INSERT INTO users (name, email, password_hash, role, mfa_secret_enc, mfa_enabled_at, onboarded_at)
     VALUES ($1, $2, $3, 'admin', $4, now(), now())
     ON CONFLICT ((lower(email))) DO NOTHING RETURNING id`,
    [DEMO_ADMIN.name, DEMO_ADMIN.email, await hashPassword(DEMO_ADMIN.password), encryptSecret(DEMO_ADMIN.totpSecret, config.MFA_ENC_KEY)],
  );
  if (admin.rows[0]) {
    for (const c of DEMO_ADMIN.recoveryCodes) {
      await db.query('INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES ($1, $2)', [
        admin.rows[0].id,
        createHash('sha256').update(c.replace(/[\s-]/g, '').toLowerCase()).digest('hex'),
      ]);
    }
  }

  // ---------- Lugares de interesse (RF25) ----------
  const { rows: poiCount } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM pois');
  if (poiCount[0]!.n === 0) {
    for (const [name, category, [lat, lng]] of POIS) {
      await db.query('INSERT INTO pois (name, category, lat, lng) VALUES ($1, $2, $3, $4)', [name, category, lat, lng]);
    }
  }

  // ---------- Uso dos últimos 30 dias (US35) ----------
  const { rows: ev } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM usage_events');
  if (ev[0]!.n < 100) {
    const net = await loadNetwork(db);
    const lines = net.lines.filter((l) => l.status === 'active');
    const stopIds = [...net.stops.keys()];
    const { rows: users } = await db.query<{ id: string }>("SELECT id FROM users WHERE role = 'user'");
    const rand = rng(42);
    const values: unknown[] = [];
    const tuples: string[] = [];
    const push = (userId: string | null, kind: string, lineId: number | null, stopId: number | null, daysAgo: number, minute: number) => {
      const i = values.length;
      values.push(userId, kind, lineId, stopId, daysAgo, minute);
      tuples.push(
        `($${i + 1}::uuid, $${i + 2}, $${i + 3}::int, $${i + 4}::int, now() - make_interval(days => $${i + 5}::int, mins => $${i + 6}::int))`,
      );
    };
    for (let d = 0; d < 30; d++) {
      const weekday = (new Date(Date.now() - d * 86_400_000).getDay() + 6) % 7 < 5;
      const n = Math.round((weekday ? 70 : 40) * (0.8 + rand() * 0.4));
      for (let k = 0; k < n; k++) {
        const u = users.length && rand() < 0.85 ? users[Math.floor(rand() * users.length)]!.id : null;
        // As linhas do começo da lista (mais centrais) são mais procuradas
        const line = lines[Math.min(lines.length - 1, Math.floor(rand() ** 2 * lines.length))]!;
        const r = rand();
        const kind =
          r < 0.3
            ? 'line_view'
            : r < 0.5
              ? 'line_search'
              : r < 0.68
                ? 'stop_view'
                : r < 0.85
                  ? 'plan'
                  : r < 0.93
                    ? 'login'
                    : r < 0.97
                      ? 'qr_scan'
                      : 'voice_search';
        const withLine = kind === 'line_view' || kind === 'line_search';
        const withStop = kind === 'stop_view' || kind === 'qr_scan';
        push(
          u,
          kind,
          withLine ? line.id : null,
          withStop ? stopIds[Math.floor(rand() * stopIds.length)]! : null,
          d,
          Math.floor(rand() * 1000),
        );
      }
    }
    for (let i = 0; i < tuples.length; i += 500) {
      const slice = tuples.slice(i, i + 500);
      const offset = i * 6;
      // Renumera os parâmetros do lote
      const sql = slice.map((t) => t.replace(/\$(\d+)/g, (_m, n: string) => `$${Number(n) - offset}`)).join(',');
      await db.query(
        `INSERT INTO usage_events (user_id, kind, line_id, stop_id, created_at) VALUES ${sql}`,
        values.slice(offset, offset + slice.length * 6),
      );
    }
  }

  // ---------- Conta de demonstração: retorno de embarque, sugestão, pontos (RF81, RF43, US57) ----------
  const demo = (await db.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1', [demoEmail])).rows[0];
  if (!demo) return;
  await db.query(
    `UPDATE trips SET boarding_outcome = CASE WHEN rn % 4 = 0 THEN 'missed' ELSE 'ok' END
       FROM (SELECT id, row_number() OVER (ORDER BY created_at) AS rn FROM trips WHERE kind = 'completed' AND boarding_outcome IS NULL) t
      WHERE trips.id = t.id`,
  );
  const { rows: sug } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM suggestions');
  if (sug[0]!.n === 0) {
    const { rows: others } = await db.query<{ id: string }>("SELECT id FROM users WHERE role = 'user' ORDER BY created_at LIMIT 4");
    const items: [string | undefined, string, string, string][] = [
      [demo.id, 'line', 'Aumentar a frequência da linha 175 no horário de pico da manhã.', 'in_review'],
      [others[1]?.id, 'stop', 'Colocar cobertura no ponto da Av. Brasil, 450 — molha muito quando chove.', 'received'],
      [others[2]?.id, 'app', 'Mostrar a lotação estimada dos ônibus no app.', 'received'],
      [others[3]?.id, 'other', 'Criar uma linha noturna para o Aeroporto.', 'done'],
    ];
    for (const [userId, category, message, status] of items) {
      if (!userId) continue;
      const seq = await db.query<{ n: number }>("SELECT nextval('suggestion_protocol_seq')::int AS n");
      await db.query('INSERT INTO suggestions (user_id, protocol, category, message, status) VALUES ($1, $2, $3, $4, $5)', [
        userId,
        `SUG-${new Date().getUTCFullYear()}-${String(seq.rows[0]!.n).padStart(5, '0')}`,
        category,
        message,
        status,
      ]);
    }
  }
  const { rows: pts } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM points_ledger');
  if (pts[0]!.n === 0) {
    const { rows: people } = await db.query<{ id: string }>("SELECT id FROM users WHERE role = 'user' ORDER BY created_at");
    const plan: [number, string, string][] = [
      [0, 'rating', 'seed:1'],
      [0, 'report_resolved', 'seed:2'],
      [0, 'boarding_feedback', 'seed:3'],
      [1, 'photo_approved', 'seed:4'],
      [1, 'report_resolved', 'seed:5'],
      [1, 'rating', 'seed:6'],
      [2, 'suggestion_done', 'seed:7'],
      [2, 'photo_approved', 'seed:8'],
      [2, 'photo_approved', 'seed:9'],
      [2, 'report_resolved', 'seed:10'],
      [3, 'rating', 'seed:11'],
    ];
    const value = { report_resolved: 10, photo_approved: 15, rating: 3, suggestion_done: 20, boarding_feedback: 1 } as Record<
      string,
      number
    >;
    for (const [idx, reason, ref] of plan) {
      const u = people[idx];
      if (!u) continue;
      await db.query(
        `WITH ins AS (INSERT INTO points_ledger (user_id, reason, ref_id, points) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING user_id, points)
         UPDATE users SET points = users.points + ins.points FROM ins WHERE users.id = ins.user_id`,
        [u.id, reason, ref, value[reason]],
      );
    }
  }

  // ---------- Uma foto pendente para a moderação (US48) ----------
  const { rows: ph } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM stop_photos');
  if (ph[0]!.n === 0) {
    const stop = (await db.query<{ id: number; lat: number; lng: number }>('SELECT id, lat, lng FROM stops ORDER BY code LIMIT 1 OFFSET 3'))
      .rows[0];
    if (stop) {
      const dir = path.resolve(config.UPLOAD_DIR);
      await mkdir(dir, { recursive: true });
      const file = `${randomUUID()}.jpg`;
      // Imagem ilustrativa gerada (um "ponto de ônibus" estilizado), sem foto real de ninguém
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#cfe3f1"/><rect y="420" width="800" height="180" fill="#8a8f94"/><rect x="250" y="160" width="300" height="20" fill="#1B4F72"/><rect x="270" y="180" width="12" height="250" fill="#555"/><rect x="518" y="180" width="12" height="250" fill="#555"/><rect x="300" y="330" width="200" height="20" fill="#7b5b3a"/><circle cx="640" cy="200" r="40" fill="#1B4F72"/><text x="640" y="214" font-size="40" text-anchor="middle" fill="#fff" font-family="sans-serif">P</text><text x="400" y="560" font-size="28" text-anchor="middle" fill="#fff" font-family="sans-serif">Cobertura quebrada (demonstração)</text></svg>`;
      const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 70 }).toBuffer();
      await writeFile(path.join(dir, file), jpeg);
      await db.query(
        `INSERT INTO stop_photos (stop_id, user_id, file_name, mime, bytes, lat, lng, kind, description)
         VALUES ($1, $2, $3, 'image/jpeg', $4, $5, $6, 'damage', 'Cobertura do ponto quebrada')`,
        [stop.id, demo.id, file, jpeg.length, stop.lat, stop.lng],
      );
    }
  }
}
