// Servidor estático mínimo para o build web do app (mobile/dist) com fallback de SPA.
// Uso: node serve-web.mjs [pasta] [porta]   (padrão: ../mobile/dist e 8081)
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv[2] ?? path.join(here, '..', 'mobile', 'dist'));
const port = Number(process.argv[3] ?? process.env.PORT ?? 8081);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

if (!existsSync(path.join(root, 'index.html'))) {
  console.error(`Build web não encontrado em ${root}. Rode: cd mobile && npx expo export -p web`);
  process.exit(1);
}

const gzCache = new Map();
function gzipCached(file, raw) {
  const key = `${file}:${raw.length}`;
  if (!gzCache.has(key)) gzCache.set(key, gzipSync(raw));
  return gzCache.get(key);
}

const server = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = path.normalize(path.join(root, urlPath));
  if (!file.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
  // Rotas do expo-router exportadas como .html (ex.: /login → login.html); senão, fallback da SPA
  if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
  if (!existsSync(file)) file = path.join(root, 'index.html');
  const raw = readFileSync(file);
  // Arquivos com hash no nome (bundle, fontes, imagens) podem ficar em cache; o HTML sempre é conferido
  const immutable = /^\/(_expo|assets)\//.test(urlPath);
  // Texto vai comprimido (como num servidor de produção): o bundle de ~1,9 MB cai para ~0,55 MB
  const ext = path.extname(file);
  const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) && ['.js', '.html', '.css', '.json', '.map'].includes(ext);
  const body = gzip ? gzipCached(file, raw) : raw;
  res.writeHead(200, {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    Vary: 'Accept-Encoding',
    ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
  });
  res.end(req.method === 'HEAD' ? undefined : body);
});
// Conexões keep-alive mais longas que as do navegador: o WebKit reaproveita sockets que o Node já fechou (padrão 5 s)
// e a carga falha com "WebKit encountered an internal error"
server.keepAliveTimeout = 120_000;
server.headersTimeout = 125_000;
server.listen(port, () => console.log(`App web em http://localhost:${port} (servindo ${root})`));
