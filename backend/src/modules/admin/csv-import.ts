import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { parse as parseCsv } from 'csv-parse/sync';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { withTransaction, type Queryable } from '../../db/pool.js';
import { AppError, badRequest } from '../../lib/errors.js';
import type { NetworkCache } from '../transit/network.js';
import { adminAudit, hexColor, hhmm, notifyNewLine, SERVICE_TYPES } from './common.js';
import { lineSchema, upsertLine } from './lines.js';

/** US34 — importação de linhas e paradas por CSV (formato em docs/CSV.md). */
export const CSV_MAX_BYTES = 2 * 1024 * 1024;
export const CSV_MAX_ROWS = 5000;

export type CsvFile = 'paradas' | 'linhas' | 'linha_paradas';
export const CSV_COLUMNS: Record<CsvFile, string[]> = {
  paradas: ['codigo', 'nome', 'lat', 'lng', 'zona'],
  linhas: ['numero', 'nome', 'origem', 'destino', 'tipo_servico', 'cor', 'primeira_saida', 'ultima_saida', 'intervalo_min', 'status'],
  linha_paradas: ['numero_linha', 'codigo_parada', 'ordem', 'minutos_desde_inicio'],
};
const REQUIRED: Record<CsvFile, string[]> = {
  paradas: ['codigo', 'nome', 'lat', 'lng'],
  linhas: ['numero', 'nome', 'origem', 'destino', 'tipo_servico', 'cor', 'primeira_saida', 'ultima_saida', 'intervalo_min'],
  linha_paradas: ['numero_linha', 'codigo_parada', 'ordem', 'minutos_desde_inicio'],
};

export interface CsvError {
  arquivo: CsvFile;
  linha: number;
  campo: string | null;
  mensagem: string;
}

const headerKey = (h: string) =>
  h
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_');

/** UTF-8 (com ou sem BOM); se não for UTF-8 válido, Latin-1 (planilhas antigas do Excel). */
export function decodeCsv(buf: Buffer): string {
  let b = buf;
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('latin1').decode(b);
  }
}

/** Lê um CSV com cabeçalho; separador `;` ou `,` pelo cabeçalho. Devolve linhas como objetos com chaves normalizadas. */
export function readCsv(file: CsvFile, buf: Buffer): { rows: { line: number; data: Record<string, string> }[]; errors: CsvError[] } {
  const text = decodeCsv(buf);
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  let records: string[][];
  try {
    records = parseCsv(text, { delimiter, skip_empty_lines: true, relax_column_count: true, trim: true }) as string[][];
  } catch (err) {
    return { rows: [], errors: [{ arquivo: file, linha: 1, campo: null, mensagem: `Arquivo CSV inválido: ${(err as Error).message}` }] };
  }
  if (!records.length) return { rows: [], errors: [{ arquivo: file, linha: 1, campo: null, mensagem: 'Arquivo vazio' }] };
  const header = records[0]!.map(headerKey);
  const missing = REQUIRED[file].filter((c) => !header.includes(c));
  if (missing.length) {
    return {
      rows: [],
      errors: [{ arquivo: file, linha: 1, campo: null, mensagem: `Colunas obrigatórias ausentes: ${missing.join(', ')}` }],
    };
  }
  if (records.length - 1 > CSV_MAX_ROWS) {
    return { rows: [], errors: [{ arquivo: file, linha: 1, campo: null, mensagem: `Máximo de ${CSV_MAX_ROWS} linhas por arquivo` }] };
  }
  return {
    rows: records.slice(1).map((rec, i) => ({ line: i + 2, data: Object.fromEntries(header.map((h, k) => [h, rec[k] ?? ''])) })),
    errors: [],
  };
}

const num = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Informe ${label}`)
    .transform((v) => Number(v.replace(',', '.')))
    .pipe(z.number({ message: `${label} inválido(a)` }).refine(Number.isFinite, `${label} inválido(a)`));

const stopRow = z.object({
  codigo: z
    .string()
    .trim()
    .min(1, 'Informe o código')
    .max(12)
    .regex(/^[\p{L}\p{N}-]+$/u, 'Código inválido'),
  nome: z.string().trim().min(2, 'Informe o nome').max(80),
  lat: num('latitude').pipe(z.number().min(-90, 'Latitude fora do intervalo').max(90, 'Latitude fora do intervalo')),
  lng: num('longitude').pipe(z.number().min(-180, 'Longitude fora do intervalo').max(180, 'Longitude fora do intervalo')),
  zona: z.string().trim().max(10).optional().default(''),
});

const SERVICE_ALIASES: Record<string, (typeof SERVICE_TYPES)[number]> = {
  normal: 'normal',
  comum: 'normal',
  executivo: 'executivo',
  noturno: 'noturno',
  expresso: 'expresso',
};
const lineRow = z.object({
  numero: z
    .string()
    .trim()
    .min(1, 'Informe o número')
    .max(10)
    .regex(/^[\p{L}\p{N}-]+$/u, 'Número inválido'),
  nome: z.string().trim().min(2, 'Informe o nome').max(80),
  origem: z.string().trim().min(2, 'Informe a origem').max(80),
  destino: z.string().trim().min(2, 'Informe o destino').max(80),
  tipo_servico: z
    .string()
    .transform((v) => SERVICE_ALIASES[headerKey(v)])
    .pipe(z.enum(SERVICE_TYPES, 'Tipo de serviço: normal, executivo, noturno ou expresso')),
  cor: z.string().trim().pipe(hexColor),
  primeira_saida: z.string().trim().pipe(hhmm),
  ultima_saida: z.string().trim().pipe(hhmm),
  intervalo_min: num('intervalo').pipe(z.number().int('Intervalo inteiro').min(2, 'Intervalo mínimo de 2 min').max(240)),
  status: z
    .string()
    .optional()
    .transform((v) => {
      const k = headerKey(v ?? '');
      return !k || k === 'ativa' || k === 'active' ? 'active' : k === 'inativa' || k === 'inactive' ? 'inactive' : k;
    })
    .pipe(z.enum(['active', 'inactive'], 'Status: ativa ou inativa')),
});
const lineStopRow = z.object({
  numero_linha: z.string().trim().min(1, 'Informe a linha'),
  codigo_parada: z.string().trim().min(1, 'Informe a parada'),
  ordem: num('ordem').pipe(z.number().int().min(1, 'Ordem a partir de 1')),
  minutos_desde_inicio: num('minutos').pipe(z.number().int().min(0, 'Minutos não podem ser negativos').max(600)),
});

export interface ImportSummary {
  paradas: { criar: number; atualizar: number; inalterado: number };
  linhas: { criar: number; atualizar: number; inalterado: number };
  trajetos: number;
}

/**
 * Valida tudo e, se `apply`, grava numa única transação (qualquer erro → nada é gravado).
 * Upsert por chave natural: código da parada e número da linha; trajeto substituído quando o arquivo traz a linha.
 */
export async function runImport(
  db: Queryable,
  files: Partial<Record<CsvFile, Buffer>>,
  apply: boolean,
): Promise<{ summary: ImportSummary; errors: CsvError[]; createdLineIds: number[] }> {
  const errors: CsvError[] = [];
  const summary: ImportSummary = {
    paradas: { criar: 0, atualizar: 0, inalterado: 0 },
    linhas: { criar: 0, atualizar: 0, inalterado: 0 },
    trajetos: 0,
  };
  const parsed = {} as { [K in CsvFile]?: { line: number; data: Record<string, string> }[] };
  for (const f of Object.keys(files) as CsvFile[]) {
    const out = readCsv(f, files[f]!);
    errors.push(...out.errors);
    parsed[f] = out.rows;
  }
  const issue = (arquivo: CsvFile, linha: number, e: z.ZodError) =>
    e.issues.forEach((i) => errors.push({ arquivo, linha, campo: String(i.path[0] ?? '') || null, mensagem: i.message }));

  // ---------- Estado atual ----------
  const [{ rows: zones }, { rows: curStops }, { rows: curLines }] = await Promise.all([
    db.query<{ id: number; code: string }>('SELECT id, code FROM fare_zones'),
    db.query<{ id: number; code: string; name: string; lat: number; lng: number; zone_id: number | null }>(
      'SELECT id, code, name, lat, lng, zone_id FROM stops',
    ),
    db.query<{
      id: number;
      code: string;
      name: string;
      origin: string;
      destination: string;
      service_type: string;
      color: string;
      first_departure: string;
      last_departure: string;
      headway_min: number;
      status: string;
      archived_at: Date | null;
    }>(
      'SELECT id, code, name, origin, destination, service_type, color, first_departure, last_departure, headway_min, status, archived_at FROM lines',
    ),
  ]);
  const zoneByCode = new Map(zones.map((z) => [z.code.toUpperCase(), z.id]));
  const stopByCode = new Map(curStops.map((s) => [s.code.toUpperCase(), s]));
  const lineByCode = new Map(curLines.map((l) => [l.code.toUpperCase(), l]));

  // ---------- Paradas ----------
  const newStops: z.infer<typeof stopRow>[] = [];
  const seenStops = new Set<string>();
  for (const { line, data } of parsed.paradas ?? []) {
    const r = stopRow.safeParse(data);
    if (!r.success) {
      issue('paradas', line, r.error);
      continue;
    }
    const key = r.data.codigo.toUpperCase();
    if (seenStops.has(key)) {
      errors.push({ arquivo: 'paradas', linha: line, campo: 'codigo', mensagem: `Código ${r.data.codigo} repetido no arquivo` });
      continue;
    }
    seenStops.add(key);
    if (r.data.zona && !zoneByCode.has(r.data.zona.toUpperCase())) {
      errors.push({ arquivo: 'paradas', linha: line, campo: 'zona', mensagem: `Zona ${r.data.zona} não existe` });
      continue;
    }
    const cur = stopByCode.get(key);
    const zoneId = r.data.zona ? zoneByCode.get(r.data.zona.toUpperCase())! : null;
    if (!cur) summary.paradas.criar++;
    else if (cur.name === r.data.nome && cur.lat === r.data.lat && cur.lng === r.data.lng && cur.zone_id === (zoneId ?? cur.zone_id))
      summary.paradas.inalterado++;
    else summary.paradas.atualizar++;
    newStops.push(r.data);
  }

  // ---------- Linhas ----------
  const newLines = new Map<string, { line: number; data: z.infer<typeof lineRow> }>();
  for (const { line, data } of parsed.linhas ?? []) {
    const r = lineRow.safeParse(data);
    if (!r.success) {
      issue('linhas', line, r.error);
      continue;
    }
    const key = r.data.numero.toUpperCase();
    if (newLines.has(key)) {
      errors.push({ arquivo: 'linhas', linha: line, campo: 'numero', mensagem: `Linha ${r.data.numero} repetida no arquivo` });
      continue;
    }
    if (r.data.primeira_saida > r.data.ultima_saida) {
      errors.push({ arquivo: 'linhas', linha: line, campo: 'ultima_saida', mensagem: 'A última saída precisa ser depois da primeira' });
      continue;
    }
    if (lineByCode.get(key)?.archived_at) {
      errors.push({ arquivo: 'linhas', linha: line, campo: 'numero', mensagem: `A linha ${r.data.numero} está arquivada` });
      continue;
    }
    newLines.set(key, { line, data: r.data });
  }

  // ---------- Trajetos ----------
  const routes = new Map<string, { ordem: number; parada: string; min: number; line: number }[]>();
  for (const { line, data } of parsed.linha_paradas ?? []) {
    const r = lineStopRow.safeParse(data);
    if (!r.success) {
      issue('linha_paradas', line, r.error);
      continue;
    }
    const lk = r.data.numero_linha.toUpperCase();
    const sk = r.data.codigo_parada.toUpperCase();
    if (!newLines.has(lk) && !lineByCode.has(lk)) {
      errors.push({ arquivo: 'linha_paradas', linha: line, campo: 'numero_linha', mensagem: `Linha ${r.data.numero_linha} não existe` });
      continue;
    }
    if (!seenStops.has(sk) && !stopByCode.has(sk)) {
      errors.push({ arquivo: 'linha_paradas', linha: line, campo: 'codigo_parada', mensagem: `Parada ${r.data.codigo_parada} não existe` });
      continue;
    }
    const list = routes.get(lk) ?? [];
    if (list.some((x) => x.ordem === r.data.ordem)) {
      errors.push({
        arquivo: 'linha_paradas',
        linha: line,
        campo: 'ordem',
        mensagem: `Ordem ${r.data.ordem} repetida na linha ${r.data.numero_linha}`,
      });
      continue;
    }
    list.push({ ordem: r.data.ordem, parada: sk, min: r.data.minutos_desde_inicio, line });
    routes.set(lk, list);
  }
  for (const [lk, list] of routes) {
    list.sort((a, b) => a.ordem - b.ordem);
    const firstLine = list[0]?.line ?? 1;
    if (list.length < 2)
      errors.push({
        arquivo: 'linha_paradas',
        linha: firstLine,
        campo: 'numero_linha',
        mensagem: `A linha ${lk} precisa de ao menos 2 paradas`,
      });
    else if (list[0]!.min !== 0)
      errors.push({
        arquivo: 'linha_paradas',
        linha: list[0]!.line,
        campo: 'minutos_desde_inicio',
        mensagem: `Na linha ${lk}, a primeira parada tem 0 minutos`,
      });
    for (let i = 1; i < list.length; i++) {
      if (list[i]!.min < list[i - 1]!.min)
        errors.push({
          arquivo: 'linha_paradas',
          linha: list[i]!.line,
          campo: 'minutos_desde_inicio',
          mensagem: `Na linha ${lk}, os minutos precisam crescer`,
        });
      if (list[i]!.parada === list[i - 1]!.parada)
        errors.push({
          arquivo: 'linha_paradas',
          linha: list[i]!.line,
          campo: 'codigo_parada',
          mensagem: `Na linha ${lk}, parada repetida em seguida`,
        });
    }
  }
  // Linha nova precisa de trajeto
  for (const [lk, { line }] of newLines) {
    if (!lineByCode.has(lk) && !routes.has(lk))
      errors.push({ arquivo: 'linhas', linha: line, campo: 'numero', mensagem: `Linha nova ${lk} sem trajeto em linha_paradas.csv` });
  }
  for (const [lk, { data }] of newLines) {
    const cur = lineByCode.get(lk);
    if (!cur) summary.linhas.criar++;
    else if (
      !routes.has(lk) &&
      cur.name === data.nome &&
      cur.origin === data.origem &&
      cur.destination === data.destino &&
      cur.service_type === data.tipo_servico &&
      cur.color.toUpperCase() === data.cor.toUpperCase() &&
      cur.first_departure === data.primeira_saida &&
      cur.last_departure === data.ultima_saida &&
      cur.headway_min === data.intervalo_min &&
      cur.status === data.status
    )
      summary.linhas.inalterado++;
    else summary.linhas.atualizar++;
  }
  summary.trajetos = routes.size;

  if (errors.length || !apply) return { summary, errors, createdLineIds: [] };

  // ---------- Gravação (uma transação) ----------
  const createdLineIds: number[] = [];
  await withTransaction(db as Parameters<typeof withTransaction>[0], async (c) => {
    const stopIds = new Map(curStops.map((s) => [s.code.toUpperCase(), s.id]));
    for (const s of newStops) {
      const zoneId = s.zona ? zoneByCode.get(s.zona.toUpperCase())! : null;
      const { rows } = await c.query<{ id: number }>(
        `INSERT INTO stops (code, name, lat, lng, zone_id) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, lat = EXCLUDED.lat, lng = EXCLUDED.lng, zone_id = COALESCE(EXCLUDED.zone_id, stops.zone_id)
         RETURNING id`,
        [s.codigo, s.nome, s.lat, s.lng, zoneId],
      );
      stopIds.set(s.codigo.toUpperCase(), rows[0]!.id);
    }
    const lineKeys = new Set([...newLines.keys(), ...routes.keys()]);
    for (const lk of lineKeys) {
      const cur = lineByCode.get(lk);
      const fromFile = newLines.get(lk)?.data;
      const route = routes.get(lk);
      let stops: { stopId: number; offsetMin: number }[];
      if (route) stops = route.map((x) => ({ stopId: stopIds.get(x.parada)!, offsetMin: x.min }));
      else {
        const { rows } = await c.query<{ stop_id: number; offset_min: number }>(
          'SELECT stop_id, offset_min FROM line_stops WHERE line_id = $1 ORDER BY seq',
          [cur!.id],
        );
        stops = rows.map((r) => ({ stopId: r.stop_id, offsetMin: r.offset_min }));
      }
      const base = fromFile
        ? {
            code: fromFile.numero,
            name: fromFile.nome,
            origin: fromFile.origem,
            destination: fromFile.destino,
            serviceType: fromFile.tipo_servico,
            color: fromFile.cor,
            status: fromFile.status,
            headwayMin: fromFile.intervalo_min,
            firstDeparture: fromFile.primeira_saida,
            lastDeparture: fromFile.ultima_saida,
          }
        : {
            code: cur!.code,
            name: cur!.name,
            origin: cur!.origin,
            destination: cur!.destination,
            serviceType: cur!.service_type,
            color: cur!.color,
            status: cur!.status,
            headwayMin: cur!.headway_min,
            firstDeparture: cur!.first_departure,
            lastDeparture: cur!.last_departure,
          };
      const input = lineSchema.parse({ ...base, stops });
      const { id, created } = await upsertLine(c, input, cur?.id);
      if (created) createdLineIds.push(id);
    }
  });
  return { summary, errors, createdLineIds };
}

export function csvImportRoutes(deps: Deps, cache: NetworkCache): Router {
  const { db, clock, logger } = deps;
  const r = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: CSV_MAX_BYTES, files: 3, fields: 5 } });
  const fields: RequestHandler = (req, res, next) =>
    upload.fields([
      { name: 'paradas', maxCount: 1 },
      { name: 'linhas', maxCount: 1 },
      { name: 'linha_paradas', maxCount: 1 },
    ])(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'payload_too_large', 'Cada arquivo pode ter no máximo 2 MB'));
        return next(badRequest('Envie os arquivos nos campos paradas, linhas e/ou linha_paradas'));
      }
      next(err as Error | undefined);
    });

  r.post('/import/csv', fields, async (req, res) => {
    const dryRun = req.query.dryRun !== '0';
    const uploaded = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const files: Partial<Record<CsvFile, Buffer>> = {};
    for (const k of ['paradas', 'linhas', 'linha_paradas'] as CsvFile[]) if (uploaded[k]?.[0]) files[k] = uploaded[k][0].buffer;
    if (!Object.keys(files).length) throw badRequest('Envie ao menos um arquivo: paradas, linhas ou linha_paradas');
    const out = await runImport(db, files, !dryRun);
    if (!dryRun && !out.errors.length) {
      const net = await cache.reload();
      await adminAudit(deps, req, 'csv.imported', 'import', null, { summary: out.summary, files: Object.keys(files) });
      for (const id of out.createdLineIds)
        notifyNewLine(deps, db, net, id, clock()).catch((err: unknown) => logger.error({ err }, 'falha ao avisar linha nova'));
    }
    res.status(!dryRun && out.errors.length ? 422 : 200).json({
      data: {
        dryRun,
        applied: !dryRun && !out.errors.length,
        summary: out.summary,
        errors: out.errors.slice(0, 500),
        totalErrors: out.errors.length,
      },
    });
  });

  // Modelos para baixar (mesmo conteúdo de docs/csv-modelos)
  r.get('/import/templates/:file', (req, res) => {
    const f = String(req.params.file).replace(/\.csv$/, '') as CsvFile;
    if (!(f in CSV_COLUMNS)) throw badRequest('Modelo inexistente');
    const example: Record<CsvFile, string> = {
      paradas: 'P900;Praça Nova;-23.1890;-45.8870;A',
      linhas: '901;Praça Nova - Terminal;Praça Nova;Terminal Central;normal;#2E86C1;05:30;22:30;20;ativa',
      linha_paradas: '901;P900;1;0\n901;P001;2;6',
    };
    res
      .set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${f}.csv"` })
      .send(`\uFEFF${CSV_COLUMNS[f].join(';')}\n${example[f]}\n`);
  });

  return r;
}
