import { readFileSync } from 'node:fs';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { decodeCsv, readCsv } from '../src/modules/admin/csv-import.js';
import { adminLogin, auditRows, expectNoSecrets, type AdminSession } from './admin-helpers.js';
import { auth, useTestApp } from './helpers.js';

const ctx = useTestApp({ withNetwork: true });
const api = () => request(ctx.app);
let admin: AdminSession;

beforeEach(async () => {
  admin = await adminLogin(ctx);
  // Os modelos usam a zona "A" (o seed completo cria A, B e C; a rede de testes não tem zonas)
  await ctx.deps.db.query("INSERT INTO fare_zones (code, name, fare_cents) VALUES ('A', 'Centro', 500)");
});

const TEMPLATE_DIR = new URL('../../docs/csv-modelos/', import.meta.url);
const template = (f: string) => readFileSync(new URL(`${f}.csv`, TEMPLATE_DIR));
const csv = (...lines: string[]) => Buffer.from(lines.join('\n'), 'utf8');

type Files = Partial<Record<'paradas' | 'linhas' | 'linha_paradas', Buffer>>;
function upload(files: Files, dryRun?: '0' | '1') {
  let req = api()
    .post(`/api/v1/admin/import/csv${dryRun ? `?dryRun=${dryRun}` : ''}`)
    .set(auth(admin.token));
  for (const [k, v] of Object.entries(files)) req = req.attach(k, v, `${k}.csv`);
  return req;
}
const templates = (): Files => ({ paradas: template('paradas'), linhas: template('linhas'), linha_paradas: template('linha_paradas') });
const count = async (sql: string, p: unknown[] = []) => (await ctx.deps.db.query<{ n: number }>(sql, p)).rows[0]!.n;

const STOPS_HEADER = 'codigo;nome;lat;lng;zona';
const LINES_HEADER = 'numero;nome;origem;destino;tipo_servico;cor;primeira_saida;ultima_saida;intervalo_min;status';
const ROUTE_HEADER = 'numero_linha;codigo_parada;ordem;minutos_desde_inicio';

describe('US34 — importação CSV: pré-visualização e gravação', () => {
  it('dryRun (padrão) mostra o resumo e não grava nada', async () => {
    const before = await count('SELECT count(*)::int AS n FROM stops');
    const res = await upload(templates()).expect(200);
    expect(res.body.data).toMatchObject({
      dryRun: true,
      applied: false,
      summary: { paradas: { criar: 1, atualizar: 0, inalterado: 0 }, linhas: { criar: 1, atualizar: 0, inalterado: 0 }, trajetos: 1 },
      errors: [],
      totalErrors: 0,
    });
    expect(await count('SELECT count(*)::int AS n FROM stops')).toBe(before);
    expect(await count("SELECT count(*)::int AS n FROM lines WHERE code = '901'")).toBe(0);
    expect(await auditRows(ctx, 'admin.csv')).toHaveLength(0);
  });

  it('dryRun=1 explícito também não grava', async () => {
    const res = await upload(templates(), '1').expect(200);
    expect(res.body.data.applied).toBe(false);
    expect(await count("SELECT count(*)::int AS n FROM stops WHERE code = 'P900'")).toBe(0);
  });

  it('dryRun=0 grava paradas, linha e trajeto numa transação, sobe a versão da rede e audita', async () => {
    const v0 = Number((await api().get('/api/v1/lines').expect(200)).headers['x-network-version']);
    const res = await upload(templates(), '0').expect(200);
    expect(res.body.data).toMatchObject({ dryRun: false, applied: true });
    const v1 = Number((await api().get('/api/v1/lines').expect(200)).headers['x-network-version']);
    expect(v1).toBeGreaterThan(v0);

    const { rows } = await ctx.deps.db.query<{ code: string; offset_min: number }>(
      `SELECT s.code, ls.offset_min FROM line_stops ls JOIN lines l ON l.id = ls.line_id JOIN stops s ON s.id = ls.stop_id
        WHERE l.code = '901' ORDER BY ls.seq`,
    );
    expect(rows).toEqual([
      { code: 'P900', offset_min: 0 },
      { code: 'P001', offset_min: 6 },
    ]);
    const pub = await api().get('/api/v1/lines?q=901').expect(200);
    expect(pub.body.data[0]).toMatchObject({ code: '901', color: '#2E86C1', stopsCount: 2 });
    const logs = await auditRows(ctx, 'admin.csv.imported');
    expect(logs).toHaveLength(1);
    expect(logs[0]!.details).toMatchObject({ files: ['paradas', 'linhas', 'linha_paradas'], summary: { trajetos: 1 } });
    expectNoSecrets(logs);
  });

  it('reenviar o mesmo arquivo é idempotente: tudo "inalterado"/atualizado sem duplicar', async () => {
    await upload(templates(), '0').expect(200);
    const res = await upload({ paradas: template('paradas') }).expect(200);
    expect(res.body.data.summary.paradas).toEqual({ criar: 0, atualizar: 0, inalterado: 1 });
    await upload(templates(), '0').expect(200);
    expect(await count("SELECT count(*)::int AS n FROM stops WHERE code = 'P900'")).toBe(1);
    expect(await count("SELECT count(*)::int AS n FROM lines WHERE code = '901'")).toBe(1);
  });

  it('atualiza linha existente sem trocar o trajeto e reconhece linha inalterada', async () => {
    const { rows } = await ctx.deps.db.query<Record<string, string | number>>("SELECT * FROM lines WHERE code = '232'");
    const l = rows[0]!;
    const row = (name: string) =>
      `232;${name};${l.origin};${l.destination};${l.service_type};${l.color};${l.first_departure};${l.last_departure};${l.headway_min};ativa`;
    const same = await upload({ linhas: csv(LINES_HEADER, row(String(l.name))) }).expect(200);
    expect(same.body.data.summary.linhas).toEqual({ criar: 0, atualizar: 0, inalterado: 1 });
    const stopsBefore = await count('SELECT count(*)::int AS n FROM line_stops WHERE line_id = $1', [l.id]);
    const res = await upload({ linhas: csv(LINES_HEADER, row('Nome renovado')) }, '0').expect(200);
    expect(res.body.data.summary.linhas).toEqual({ criar: 0, atualizar: 1, inalterado: 0 });
    const { rows: after } = await ctx.deps.db.query<{ name: string }>('SELECT name FROM lines WHERE id = $1', [l.id]);
    expect(after[0]!.name).toBe('Nome renovado');
    expect(await count('SELECT count(*)::int AS n FROM line_stops WHERE line_id = $1', [l.id])).toBe(stopsBefore);
  });

  it('substitui só o trajeto de uma linha existente', async () => {
    const res = await upload({ linha_paradas: csv(ROUTE_HEADER, '232;P001;1;0', '232;P002;2;4', '232;P003;3;4') }, '0').expect(200);
    expect(res.body.data.summary).toMatchObject({ trajetos: 1, linhas: { criar: 0, atualizar: 0 } });
    expect(await count("SELECT count(*)::int AS n FROM line_stops ls JOIN lines l ON l.id = ls.line_id WHERE l.code = '232'")).toBe(3);
  });

  it('atualiza parada existente e aplica zona tarifária existente', async () => {
    await api().post('/api/v1/admin/fares').set(auth(admin.token)).send({ code: 'B', name: 'Bairros', fareCents: 450 }).expect(201);
    const res = await upload({ paradas: csv(STOPS_HEADER, 'P001;Terminal Renovado;-23.18;-45.88;b') }, '0').expect(200);
    expect(res.body.data.summary.paradas).toEqual({ criar: 0, atualizar: 1, inalterado: 0 });
    const { rows } = await ctx.deps.db.query<{ name: string; zone_id: number | null }>(
      "SELECT name, zone_id FROM stops WHERE code = 'P001'",
    );
    expect(rows[0]!.name).toBe('Terminal Renovado');
    expect(rows[0]!.zone_id).not.toBeNull();
  });
});

describe('US34 — formatos aceitos (aliases, BOM, separador, Latin-1)', () => {
  it('aceita BOM, cabeçalho com acento/maiúsculas, vírgula decimal e alias "comum"/"inativa"', async () => {
    const files: Files = {
      paradas: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), csv('Código;Nome;Lat;Lng;Zona', 'P777;Ponto Novo;-23,1890;-45,8870;')]),
      linhas: csv(
        'Número;Nome;Origem;Destino;Tipo Serviço;Cor;Primeira Saída;Última Saída;Intervalo-Min;Status',
        '777;Linha Teste;Origem X;Destino Y;Comum;#00aa00;06:00;20:00;15;Inativa',
      ),
      linha_paradas: csv('Número Linha;Código Parada;Ordem;Minutos desde início', '777;P777;1;0', '777;p001;2;5'),
    };
    const res = await upload(files, '0').expect(200);
    expect(res.body.data.errors).toEqual([]);
    const { rows } = await ctx.deps.db.query<{ service_type: string; status: string; color: string }>(
      "SELECT service_type, status, color FROM lines WHERE code = '777'",
    );
    expect(rows[0]).toEqual({ service_type: 'normal', status: 'inactive', color: '#00AA00' });
    const { rows: s } = await ctx.deps.db.query<{ lat: number }>("SELECT lat FROM stops WHERE code = 'P777'");
    expect(s[0]!.lat).toBeCloseTo(-23.189);
  });

  it('detecta separador vírgula pelo cabeçalho', async () => {
    const res = await upload({ paradas: csv('codigo,nome,lat,lng', 'P778,Ponto Vírgula,-23.2,-45.9') }).expect(200);
    expect(res.body.data.summary.paradas.criar).toBe(1);
    expect(res.body.data.errors).toEqual([]);
  });

  it('lê arquivo em Latin-1 (Excel antigo) sem estragar acentos', async () => {
    const latin1 = Buffer.from(`${STOPS_HEADER}\nP779;Praça São João;-23.2;-45.9;\n`, 'latin1');
    expect(decodeCsv(latin1)).toContain('Praça São João');
    await upload({ paradas: latin1 }, '0').expect(200);
    const { rows } = await ctx.deps.db.query<{ name: string }>("SELECT name FROM stops WHERE code = 'P779'");
    expect(rows[0]!.name).toBe('Praça São João');
  });

  it('readCsv: arquivo vazio, só cabeçalho e CSV malformado', () => {
    expect(readCsv('paradas', Buffer.alloc(0)).errors[0]!.mensagem).toBe('Arquivo vazio');
    expect(readCsv('paradas', csv(STOPS_HEADER))).toEqual({ rows: [], errors: [] });
    expect(readCsv('paradas', csv(STOPS_HEADER, 'P1;"sem fim;1;2')).errors[0]!.mensagem).toMatch(/Arquivo CSV inválido/);
  });
});

describe('US34 — erros por linha (com número da linha do arquivo)', () => {
  it('paradas inválidas: relata arquivo, linha, campo e mensagem; dryRun=0 responde 422 e não grava nada', async () => {
    const files: Files = {
      paradas: csv(
        STOPS_HEADER,
        'P801;Ponto Bom;-23.1;-45.8;', // linha 2: ok
        'P802;Ponto Ruim;-123;-45.8;', // linha 3: latitude
        'P803;X;-23.1;-45.8;', // linha 4: nome curto
        'P801;Repetido;-23.1;-45.8;', // linha 5: repetido
        'P804;Sem Zona;-23.1;-45.8;ZZ', // linha 6: zona inexistente
        'P805;Lng ruim;-23.1;abc;', // linha 7: longitude não numérica
      ),
    };
    const res = await upload(files, '0').expect(422);
    expect(res.body.data.applied).toBe(false);
    const errs = res.body.data.errors.map((e: { linha: number; campo: string }) => [e.linha, e.campo]);
    expect(errs).toEqual(
      expect.arrayContaining([
        [3, 'lat'],
        [4, 'nome'],
        [5, 'codigo'],
        [6, 'zona'],
        [7, 'lng'],
      ]),
    );
    expect(res.body.data.errors.every((e: { arquivo: string }) => e.arquivo === 'paradas')).toBe(true);
    expect(res.body.data.totalErrors).toBe(res.body.data.errors.length);
    expect(await count("SELECT count(*)::int AS n FROM stops WHERE code LIKE 'P80%'")).toBe(0);
    expect(await auditRows(ctx, 'admin.csv')).toHaveLength(0);
  });

  it('linhas inválidas: tipo, cor, horário, intervalo, status, repetida, arquivada e sem trajeto', async () => {
    const u = await import('./helpers.js').then((h) => h.registerAndLogin(ctx, { email: 'fa@email.com' }));
    const id175 = (await ctx.deps.db.query<{ id: number }>("SELECT id FROM lines WHERE code = '175'")).rows[0]!.id;
    await api().put(`/api/v1/me/favorites/${id175}`).set(auth(u.token)).expect(200);
    await api().delete(`/api/v1/admin/lines/${id175}`).set(auth(admin.token)).expect(200);
    const ok = (n: string) => `${n};Linha ${n};Origem;Destino;normal;#112233;05:00;23:00;10;ativa`;
    const res = await upload({
      linhas: csv(
        LINES_HEADER,
        '501;Linha;Origem;Destino;onibus;#112233;05:00;23:00;10;ativa', // 2 tipo
        '502;Linha;Origem;Destino;normal;vermelho;05:00;23:00;10;ativa', // 3 cor
        '503;Linha;Origem;Destino;normal;#112233;5h;23:00;10;ativa', // 4 horário
        '504;Linha;Origem;Destino;normal;#112233;05:00;23:00;1;ativa', // 5 intervalo
        '505;Linha;Origem;Destino;normal;#112233;05:00;23:00;10;pausada', // 6 status
        '506;Linha;Origem;Destino;normal;#112233;23:00;05:00;10;ativa', // 7 última antes da primeira
        ok('232'), // 8 ok (existente)
        ok('232'), // 9 repetida
        ok('175'), // 10 arquivada
        ok('507'), // 11 nova sem trajeto
      ),
    }).expect(200);
    const errs = res.body.data.errors.map((e: { linha: number; campo: string }) => [e.linha, e.campo]);
    expect(errs).toEqual(
      expect.arrayContaining([
        [2, 'tipo_servico'],
        [3, 'cor'],
        [4, 'primeira_saida'],
        [5, 'intervalo_min'],
        [6, 'status'],
        [7, 'ultima_saida'],
        [9, 'numero'],
        [10, 'numero'],
        [11, 'numero'],
      ]),
    );
    expect(errs.some(([l]: [number]) => l === 8)).toBe(false);
  });

  it('trajetos inválidos: linha/parada inexistentes, ordem repetida, 1 parada, início ≠ 0, minutos decrescentes, parada repetida', async () => {
    const res = await upload({
      linha_paradas: csv(
        ROUTE_HEADER,
        '999;P001;1;0', // 2 linha inexistente
        '232;PXXX;1;0', // 3 parada inexistente
        '232;P001;1;0', // 4 ok
        '232;P002;1;3', // 5 ordem repetida
        '232;P002;2;5', // 6 ok
        '232;P003;3;2', // 7 minutos decrescentes
        '232;P003;4;8', // 8 parada repetida em seguida
        '08;P001;1;0', // 9 só uma parada
        '301;P001;1;2', // 10 início ≠ 0
        '301;P002;2;4',
        '301;P002;x;4', // 12 ordem não numérica
      ),
    }).expect(200);
    const errs = res.body.data.errors.map((e: { linha: number; campo: string }) => [e.linha, e.campo]);
    expect(errs).toEqual(
      expect.arrayContaining([
        [2, 'numero_linha'],
        [3, 'codigo_parada'],
        [5, 'ordem'],
        [7, 'minutos_desde_inicio'],
        [8, 'codigo_parada'],
        [9, 'numero_linha'],
        [10, 'minutos_desde_inicio'],
        [12, 'ordem'],
      ]),
    );
  });

  it('cabeçalho sem colunas obrigatórias → erro na linha 1', async () => {
    const res = await upload({ paradas: csv('codigo;nome', 'P1;Ponto') }).expect(200);
    expect(res.body.data.errors).toEqual([
      { arquivo: 'paradas', linha: 1, campo: null, mensagem: 'Colunas obrigatórias ausentes: lat, lng' },
    ]);
  });

  it('erro em um arquivo impede gravar os outros (uma transação só)', async () => {
    const res = await upload(
      { paradas: csv(STOPS_HEADER, 'P811;Ponto Bom;-23.1;-45.8;'), linhas: csv(LINES_HEADER, '1;X;Y;Z;normal;#000000;05:00;06:00;10;') },
      '0',
    ).expect(422);
    expect(res.body.data.totalErrors).toBeGreaterThan(0);
    expect(await count("SELECT count(*)::int AS n FROM stops WHERE code = 'P811'")).toBe(0);
  });
});

describe('US34 — envio e modelos', () => {
  it('sem arquivo → 400; campo desconhecido → 400', async () => {
    const none = await api().post('/api/v1/admin/import/csv').set(auth(admin.token)).field('x', '1').expect(400);
    expect(none.body.error.message).toContain('Envie ao menos um arquivo');
    await api().post('/api/v1/admin/import/csv').set(auth(admin.token)).attach('outro', csv('a'), 'outro.csv').expect(400);
  });

  it('arquivo acima de 2 MB → 413', async () => {
    const big = Buffer.alloc(2 * 1024 * 1024 + 10, 'a');
    const res = await upload({ paradas: big }).expect(413);
    expect(res.body.error.code).toBe('payload_too_large');
  });

  it('mais de 5000 linhas → erro de limite', async () => {
    const rows = Array.from({ length: 5001 }, (_, i) => `Q${i};Ponto ${i};-23.1;-45.8;`);
    const res = await upload({ paradas: csv(STOPS_HEADER, ...rows) }).expect(200);
    expect(res.body.data.errors[0].mensagem).toBe('Máximo de 5000 linhas por arquivo');
  });

  it.each(['paradas', 'linhas', 'linha_paradas'])('modelo %s.csv: text/csv com BOM, igual ao de docs/csv-modelos', async (f) => {
    const res = await api()
      .get(`/api/v1/admin/import/templates/${f}.csv`)
      .set(auth(admin.token))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${f}.csv"`);
    const body = res.body as Buffer;
    expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(body.toString('utf8').replace(/\r\n/g, '\n').trim()).toBe(template(f).toString('utf8').replace(/\r\n/g, '\n').trim());
  });

  it('modelo inexistente → 400', async () => {
    await api().get('/api/v1/admin/import/templates/usuarios.csv').set(auth(admin.token)).expect(400);
  });

  it('os modelos de docs/csv-modelos importam sem erro (sem extensão também funciona)', async () => {
    await api().get('/api/v1/admin/import/templates/linhas').set(auth(admin.token)).expect(200);
    const res = await upload(templates()).expect(200);
    expect(res.body.data.totalErrors).toBe(0);
  });
});
