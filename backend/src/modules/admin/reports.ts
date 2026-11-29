import { Router, type Response } from 'express';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { badRequest } from '../../lib/errors.js';
import { parse } from '../../lib/http.js';
import { CATEGORY_LABEL, type ReportCategory } from '../community/reports.js';
import type { NetworkCache } from '../transit/network.js';
import { adminAudit } from './common.js';

/** US35/RF37 — relatórios de uso e de avaliações; US36 — exportação CSV/JSON. */
export const MAX_REPORT_DAYS = 366;

const TZ = 'America/Sao_Paulo';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const localDate = (d: Date) => dayFmt.format(d);

const rangeSchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

/** Período em datas locais (inclusive). Padrão: últimos 30 dias. */
export function resolveRange(now: Date, from?: string, to?: string) {
  const end = to ?? localDate(now);
  const start = from ?? localDate(new Date(Date.parse(`${end}T12:00:00Z`) - 29 * 86_400_000));
  if (start > end) throw badRequest('A data inicial precisa ser antes da final');
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
  if (days > MAX_REPORT_DAYS) throw badRequest(`Período máximo de ${MAX_REPORT_DAYS} dias`);
  return { from: start, to: end, days };
}

/** Todas as datas do período (para séries sem buracos). */
function eachDay(from: string, days: number): string[] {
  return Array.from({ length: days }, (_, i) => new Date(Date.parse(`${from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
}

/**
 * US36 — célula segura para planilhas: valores que começam com = + - @ TAB ou CR recebem `'` na frente
 * (evita que o Excel/LibreOffice execute fórmulas — injeção de CSV).
 */
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(sections: { title: string; header: string[]; rows: unknown[][] }[]): string {
  const out: string[] = [];
  for (const s of sections) {
    out.push(csvCell(s.title), s.header.map(csvCell).join(';'), ...s.rows.map((r) => r.map(csvCell).join(';')), '');
  }
  return `\uFEFF${out.join('\r\n')}`;
}

function sendCsv(res: Response, name: string, body: string) {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` }).send(body);
}

export function adminReportRoutes(deps: Deps, cache: NetworkCache): Router {
  const { db, clock } = deps;
  const r = Router();
  const bounds = `($1::date)::timestamp AT TIME ZONE '${TZ}'`;
  const boundsEnd = `($2::date + 1)::timestamp AT TIME ZONE '${TZ}'`;

  async function usage(from: string, to: string, days: number) {
    const now = clock();
    const p = [from, to];
    const [active, signups, plans, top, kpi, qr, boarding] = await Promise.all([
      db.query<{ day: string; n: number }>(
        `SELECT to_char((created_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day, count(DISTINCT user_id)::int AS n
           FROM usage_events WHERE created_at >= ${bounds} AND created_at < ${boundsEnd} AND user_id IS NOT NULL GROUP BY 1`,
        p,
      ),
      db.query<{ day: string; n: number }>(
        `SELECT to_char((created_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day, count(*)::int AS n
           FROM users WHERE created_at >= ${bounds} AND created_at < ${boundsEnd} GROUP BY 1`,
        p,
      ),
      db.query<{ day: string; n: number }>(
        `SELECT to_char((created_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day, count(*)::int AS n
           FROM usage_events WHERE kind = 'plan' AND created_at >= ${bounds} AND created_at < ${boundsEnd} GROUP BY 1`,
        p,
      ),
      db.query<{ line_id: number; searches: number; views: number }>(
        `SELECT line_id, count(*) FILTER (WHERE kind = 'line_search')::int AS searches, count(*) FILTER (WHERE kind = 'line_view')::int AS views
           FROM usage_events WHERE line_id IS NOT NULL AND created_at >= ${bounds} AND created_at < ${boundsEnd}
          GROUP BY line_id ORDER BY count(*) DESC LIMIT 10`,
        p,
      ),
      db.query<{ a7: number; a30: number; users: number }>(
        `SELECT (SELECT count(DISTINCT user_id)::int FROM usage_events WHERE created_at > $1::timestamptz - interval '7 days') AS a7,
                (SELECT count(DISTINCT user_id)::int FROM usage_events WHERE created_at > $1::timestamptz - interval '30 days') AS a30,
                (SELECT count(*)::int FROM users WHERE role = 'user') AS users`,
        [now],
      ),
      db.query<{ n: number; voice: number; searches: number }>(
        `SELECT count(*) FILTER (WHERE kind = 'qr_scan')::int AS n, count(*) FILTER (WHERE kind = 'voice_search')::int AS voice,
                count(*) FILTER (WHERE kind = 'line_search')::int AS searches
           FROM usage_events WHERE created_at >= ${bounds} AND created_at < ${boundsEnd}`,
        p,
      ),
      db.query<{ ok: number; total: number }>(
        `SELECT count(*) FILTER (WHERE boarding_outcome = 'ok')::int AS ok, count(boarding_outcome)::int AS total
           FROM trips WHERE created_at >= ${bounds} AND created_at < ${boundsEnd}`,
        p,
      ),
    ]);
    const net = await cache.get();
    const series = (rows: { day: string; n: number }[]) => {
      const m = new Map(rows.map((x) => [x.day, x.n]));
      return eachDay(from, days).map((d) => ({ date: d, value: m.get(d) ?? 0 }));
    };
    const b = boarding.rows[0]!;
    return {
      from,
      to,
      kpis: {
        active7: kpi.rows[0]!.a7,
        active30: kpi.rows[0]!.a30,
        users: kpi.rows[0]!.users,
        qrScans: qr.rows[0]!.n,
        voiceSearches: qr.rows[0]!.voice,
        lineSearches: qr.rows[0]!.searches,
        boardingSuccessRate: b.total ? Math.round((b.ok / b.total) * 1000) / 10 : null,
        boardingFeedbacks: b.total,
      },
      activeByDay: series(active.rows),
      signupsByDay: series(signups.rows),
      plansByDay: series(plans.rows),
      topLines: top.rows.map((t) => {
        const l = net.lineById.get(t.line_id);
        return { lineId: t.line_id, code: l?.code ?? '?', name: l?.name ?? '', searches: t.searches, views: t.views };
      }),
    };
  }

  async function ratings(from: string, to: string) {
    const p = [from, to];
    const [byLine, dist, weekly, cats] = await Promise.all([
      db.query<{ line_id: number; avg: number; n: number }>(
        `SELECT line_id, round(avg(score)::numeric, 2)::float AS avg, count(*)::int AS n FROM line_ratings
          WHERE updated_at >= ${bounds} AND updated_at < ${boundsEnd} GROUP BY line_id ORDER BY avg DESC, n DESC`,
        p,
      ),
      db.query<{ score: number; n: number }>(
        `SELECT score, count(*)::int AS n FROM line_ratings WHERE updated_at >= ${bounds} AND updated_at < ${boundsEnd} GROUP BY score`,
        p,
      ),
      db.query<{ week: string; avg: number; n: number }>(
        `SELECT to_char(date_trunc('week', updated_at AT TIME ZONE '${TZ}'), 'YYYY-MM-DD') AS week, round(avg(score)::numeric, 2)::float AS avg, count(*)::int AS n
           FROM line_ratings WHERE updated_at >= ${bounds} AND updated_at < ${boundsEnd} GROUP BY 1 ORDER BY 1`,
        p,
      ),
      db.query<{ category: ReportCategory; n: number }>(
        `SELECT category, count(*)::int AS n FROM reports WHERE created_at >= ${bounds} AND created_at < ${boundsEnd} GROUP BY 1 ORDER BY 2 DESC`,
        p,
      ),
    ]);
    const net = await cache.get();
    const lines = byLine.rows.map((x) => {
      const l = net.lineById.get(x.line_id);
      return { lineId: x.line_id, code: l?.code ?? '?', name: l?.name ?? '', color: l?.color ?? '#888888', average: x.avg, count: x.n };
    });
    const total = dist.rows.reduce((a, x) => a + x.n, 0);
    const sum = dist.rows.reduce((a, x) => a + x.n * x.score, 0);
    return {
      from,
      to,
      kpis: {
        average: total ? Math.round((sum / total) * 100) / 100 : null,
        ratings: total,
        reports: cats.rows.reduce((a, x) => a + x.n, 0),
      },
      byLine: lines,
      worstLines: [...lines]
        .filter((l) => l.count >= 1)
        .sort((a, b) => a.average - b.average || b.count - a.count)
        .slice(0, 5),
      distribution: [1, 2, 3, 4, 5].map((s) => ({ score: s, count: dist.rows.find((x) => x.score === s)?.n ?? 0 })),
      weekly: weekly.rows.map((w) => ({ week: w.week, average: w.avg, count: w.n })),
      reportsByCategory: cats.rows.map((c) => ({ category: c.category, label: CATEGORY_LABEL[c.category], count: c.n })),
    };
  }

  r.get('/reports/usage', async (req, res) => {
    const q = parse(rangeSchema, req.query);
    const range = resolveRange(clock(), q.from, q.to);
    const data = await usage(range.from, range.to, range.days);
    if (q.format === 'json') {
      if (req.query.format === 'json') await adminAudit(deps, req, 'report.exported', 'report', 'usage', { format: 'json', ...range });
      res.json({ data });
      return;
    }
    await adminAudit(deps, req, 'report.exported', 'report', 'usage', { format: 'csv', ...range });
    sendCsv(
      res,
      `relatorio-uso-${localDate(clock())}.csv`,
      toCsv([
        { title: `Relatório de uso — ${range.from} a ${range.to}`, header: ['Indicador', 'Valor'], rows: Object.entries(data.kpis) },
        { title: 'Usuários ativos por dia', header: ['Data', 'Ativos'], rows: data.activeByDay.map((d) => [d.date, d.value]) },
        { title: 'Cadastros por dia', header: ['Data', 'Cadastros'], rows: data.signupsByDay.map((d) => [d.date, d.value]) },
        { title: 'Planejamentos por dia', header: ['Data', 'Planos'], rows: data.plansByDay.map((d) => [d.date, d.value]) },
        {
          title: 'Linhas mais buscadas/vistas',
          header: ['Linha', 'Nome', 'Buscas', 'Visualizações'],
          rows: data.topLines.map((t) => [t.code, t.name, t.searches, t.views]),
        },
      ]),
    );
  });

  r.get('/reports/ratings', async (req, res) => {
    const q = parse(rangeSchema, req.query);
    const range = resolveRange(clock(), q.from, q.to);
    const data = await ratings(range.from, range.to);
    if (q.format === 'json') {
      if (req.query.format === 'json') await adminAudit(deps, req, 'report.exported', 'report', 'ratings', { format: 'json', ...range });
      res.json({ data });
      return;
    }
    await adminAudit(deps, req, 'report.exported', 'report', 'ratings', { format: 'csv', ...range });
    sendCsv(
      res,
      `relatorio-avaliacoes-${localDate(clock())}.csv`,
      toCsv([
        { title: `Relatório de avaliações — ${range.from} a ${range.to}`, header: ['Indicador', 'Valor'], rows: Object.entries(data.kpis) },
        {
          title: 'Média por linha',
          header: ['Linha', 'Nome', 'Média', 'Avaliações'],
          rows: data.byLine.map((l) => [l.code, l.name, l.average, l.count]),
        },
        { title: 'Distribuição das notas', header: ['Nota', 'Quantidade'], rows: data.distribution.map((d) => [d.score, d.count]) },
        {
          title: 'Evolução semanal',
          header: ['Semana', 'Média', 'Avaliações'],
          rows: data.weekly.map((w) => [w.week, w.average, w.count]),
        },
        {
          title: 'Denúncias por categoria',
          header: ['Categoria', 'Quantidade'],
          rows: data.reportsByCategory.map((c) => [c.label, c.count]),
        },
      ]),
    );
  });

  // Visão geral do painel (B-02): KPIs principais
  r.get('/overview', async (_req, res) => {
    const now = clock();
    const { rows } = await db.query<{
      a7: number;
      a30: number;
      lines: number;
      open_reports: number;
      avg: number | null;
      pending_photos: number;
      suggestions: number;
      maint: number;
    }>(
      `SELECT (SELECT count(DISTINCT user_id)::int FROM usage_events WHERE created_at > $1::timestamptz - interval '7 days') AS a7,
              (SELECT count(DISTINCT user_id)::int FROM usage_events WHERE created_at > $1::timestamptz - interval '30 days') AS a30,
              (SELECT count(*)::int FROM lines WHERE status = 'active' AND archived_at IS NULL) AS lines,
              (SELECT count(*)::int FROM reports WHERE status IN ('received', 'in_review')) AS open_reports,
              (SELECT round(avg(score)::numeric, 2)::float FROM line_ratings) AS avg,
              (SELECT count(*)::int FROM stop_photos WHERE status = 'pending') AS pending_photos,
              (SELECT count(*)::int FROM suggestions WHERE status IN ('received', 'in_review')) AS suggestions,
              (SELECT count(*)::int FROM service_alerts WHERE kind = 'maintenance' AND ends_at > $1) AS maint`,
      [now],
    );
    const k = rows[0]!;
    res.json({
      data: {
        active7: k.a7,
        active30: k.a30,
        activeLines: k.lines,
        openReports: k.open_reports,
        averageRating: k.avg,
        pendingPhotos: k.pending_photos,
        openSuggestions: k.suggestions,
        upcomingMaintenance: k.maint,
      },
    });
  });

  return r;
}
