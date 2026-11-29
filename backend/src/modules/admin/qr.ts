import { Router, type Request } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { Deps } from '../../app.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { idParam, parse } from '../../lib/http.js';
import type { NetworkCache } from '../transit/network.js';
import { adminAudit } from './common.js';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Endereço público gravado no QR de cada ponto (US45). */
export function stopQrUrl(deps: Deps, req: Request, code: string): string {
  const base = deps.config.PUBLIC_SHARE_URL ? deps.config.PUBLIC_SHARE_URL.replace(/\/s\/?$/, '') : `${req.protocol}://${req.get('host')}`;
  return `${base}/p/${encodeURIComponent(code)}`;
}

/** C-07 — QR por parada (PNG/SVG) e folha A4 para imprimir vários. */
export function adminQrRoutes(deps: Deps, cache: NetworkCache): Router {
  const r = Router();

  r.get('/stops/qr-sheet', async (req, res) => {
    const q = parse(
      z.object({
        ids: z
          .string()
          .regex(/^\d+(,\d+)*$/, 'Informe os ids separados por vírgula')
          .max(2000),
      }),
      req.query,
    );
    const net = await cache.get();
    const ids = [...new Set(q.ids.split(',').map(Number))].slice(0, 60);
    const stops = ids.flatMap((id) => (net.stops.get(id) ? [net.stops.get(id)!] : []));
    if (!stops.length) throw badRequest('Nenhuma parada encontrada');
    const cards = await Promise.all(
      stops.map(async (s) => {
        const svg = await QRCode.toString(stopQrUrl(deps, req, s.code), { type: 'svg', margin: 1, width: 180 });
        return `<div class="card">${svg}<strong>${esc(s.code)}</strong><span>${esc(s.name)}</span><small>Aponte a câmera do app Mobilidade Urbana</small></div>`;
      }),
    );
    await adminAudit(deps, req, 'qr.sheet', 'stop', null, { count: stops.length });
    res.set({
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:",
    }).send(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>QR dos pontos</title><style>
@page{size:A4;margin:12mm}body{font-family:system-ui,sans-serif;margin:0}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8mm}
.card{border:1px dashed #999;border-radius:8px;padding:6mm;display:flex;flex-direction:column;align-items:center;text-align:center;break-inside:avoid}
.card svg{width:45mm;height:45mm}strong{font-size:16pt;margin-top:2mm}span{font-size:10pt}small{font-size:7pt;color:#555;margin-top:1mm}
@media print{.noprint{display:none}}</style></head><body><p class="noprint"><button onclick="print()">Imprimir</button></p>
<div class="grid">${cards.join('')}</div></body></html>`);
  });

  r.get('/stops/:id/qr', async (req, res) => {
    const id = parse(idParam, req.params.id);
    const q = parse(z.object({ format: z.enum(['png', 'svg', 'json']).default('png') }), req.query);
    const stop = (await cache.get()).stops.get(id);
    if (!stop) throw notFound('Parada');
    const url = stopQrUrl(deps, req, stop.code);
    if (q.format === 'svg') {
      res.type('image/svg+xml').send(await QRCode.toString(url, { type: 'svg', margin: 2, width: 512 }));
    } else if (q.format === 'json') {
      res.json({ data: { url, code: stop.code, name: stop.name, pngDataUrl: await QRCode.toDataURL(url, { margin: 2, width: 512 }) } });
    } else {
      res
        .set('Content-Disposition', `inline; filename="qr-${stop.code}.png"`)
        .type('image/png')
        .send(await QRCode.toBuffer(url, { margin: 2, width: 512 }));
    }
  });

  return r;
}

/** Rota pública do QR: /p/<codigo> abre o app no aparelho (deep link) ou o app web. */
export function publicStopLink(deps: Deps, cache: NetworkCache): Router {
  const r = Router();
  r.get('/p/:code', async (req, res) => {
    const code = String(req.params.code).slice(0, 20);
    const stop = [...(await cache.get()).stops.values()].find((s) => s.code.toUpperCase() === code.toUpperCase());
    if (!stop) {
      res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><p>Ponto não encontrado.</p>');
      return;
    }
    const web = `${deps.config.PUBLIC_APP_URL.replace(/\/reset-password.*$/, '')}/stops/${stop.id}`;
    const deep = `mobilidade://stops/${stop.id}`;
    const ua = String(req.headers['user-agent'] ?? '');
    if (/Android|iPhone|iPad/i.test(ua) && req.query.web !== '1') {
      // Tenta abrir o app; se não estiver instalado, a página oferece o app web
      res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'").type('html')
        .send(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(stop.name)}</title>
<style>body{font-family:system-ui,sans-serif;padding:24px;text-align:center}a{display:block;margin:12px auto;padding:14px;border-radius:10px;background:#1B4F72;color:#fff;text-decoration:none;max-width:320px}</style></head>
<body><h1>${esc(stop.name)}</h1><p>Ponto ${esc(stop.code)}</p><a href="${esc(deep)}">Abrir no app</a><a href="${esc(web)}" style="background:#555">Abrir no navegador</a>
<script>location.href=${JSON.stringify(deep)};</script></body></html>`);
      return;
    }
    res.redirect(302, web);
  });
  return r;
}
