import { createHmac } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const API = process.env.API_URL ?? 'http://localhost:3333';
export const DEMO = { email: 'marina@email.com', password: 'Senha@123' };

export const uniqueEmail = (tag: string) => `${tag}.${Date.now()}.${Math.floor(Math.random() * 1e4)}@teste.com`;

/** Cria uma conta direto pela API (mais rápido que pela tela). */
export async function createUser(request: APIRequestContext, name = 'Teste E2E', password = 'Senha123') {
  const email = uniqueEmail('e2e');
  const res = await request.post(`${API}/api/v1/auth/register`, { data: { name, email, password } });
  expect(res.status()).toBe(201);
  return { email, password, name, token: (await res.json()).data.token as string };
}

export async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('E-mail').filter({ visible: true }).fill(email);
  await page.getByLabel('Senha').filter({ visible: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  // O início ainda busca o painel e a localização: um page.goto no meio disso derruba a navegação no WebKit
  // ("WebKit encountered an internal error"). Espera a rede acalmar (sem falhar se houver atualização periódica).
  await settle(page);
}

/** Espera não haver requisições em andamento por 500 ms (no máximo `max` ms). Útil depois de navegação interna da SPA. */
export async function settle(page: Page, max = 5_000) {
  let inflight = 0;
  let last = Date.now();
  const up = () => {
    inflight++;
    last = Date.now();
  };
  const down = () => {
    inflight = Math.max(0, inflight - 1);
    last = Date.now();
  };
  page.on('request', up);
  page.on('requestfinished', down);
  page.on('requestfailed', down);
  const start = Date.now();
  // Dá tempo para os efeitos da tela nova dispararem as primeiras requisições
  await page.waitForTimeout(300);
  while (Date.now() - start < max && (inflight > 0 || Date.now() - last < 500)) await page.waitForTimeout(100);
  page.off('request', up);
  page.off('requestfinished', down);
  page.off('requestfailed', down);
}

export async function openTab(page: Page, name: 'Início' | 'Linhas' | 'Mapa' | 'Paradas' | 'Perfil') {
  await page.getByRole('tab', { name }).filter({ visible: true }).click();
}

/**
 * Erros de execução da página (ignora tiles do mapa sem internet).
 * No WebKit, uma requisição cancelada porque a página mudou de endereço no meio do caminho aparece como
 * "Fetch API cannot load … due to access control checks" — não é erro do app (no Chromium ela nem é registrada).
 */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  const webkit = page.context().browser()?.browserType().name() === 'webkit';
  page.on('pageerror', (e) => {
    if (!(webkit && /due to access control checks/.test(e.message))) errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() !== 'error' || /Failed to load resource|ERR_TUNNEL|ERR_INTERNET|ERR_NAME/.test(m.text())) return;
    if (webkit && /due to access control checks/.test(m.text())) return;
    errors.push(m.text());
  });
  return errors;
}

// ---------------------------------------------------------------------------------------------
// Sprint 3 — painel administrativo (2FA obrigatório) e utilidades
// ---------------------------------------------------------------------------------------------

/** Admin de demonstração do seed (backend/src/db/demo-sprint3.ts). */
export const ADMIN = { email: 'admin@mobilidade.gov.br', password: 'Admin@123', totpSecret: 'MOBILIDADEURBANADEMOADMINSECRET2' };
export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
export const visible = <T extends { filter: (o: { visible: boolean }) => T }>(l: T) => l.filter({ visible: true });

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of text.replace(/=+$/g, '').toUpperCase()) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** RFC 6238 (HMAC-SHA1, 6 dígitos, 30 s) — mesma lógica de backend/src/lib/totp.ts. */
export function totp(secret: string, step = Math.floor(Date.now() / 30_000)): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const off = h[h.length - 1]! & 15;
  const code = ((h[off]! & 0x7f) << 24) | (h[off + 1]! << 16) | (h[off + 2]! << 8) | h[off + 3]!;
  return String(code % 1_000_000).padStart(6, '0');
}

/**
 * A API recusa um passo TOTP já usado (antirreplay). Guarda o último passo usado por segredo num arquivo temporário
 * (vale entre os workers e projetos) e devolve um código ainda não usado — esperando o próximo passo se preciso.
 */
const STATE_FILE = path.join(tmpdir(), 'dmr-e2e-totp.json');
type TotpState = { steps: Record<string, number>; adminToken?: string };
const readState = (): TotpState => {
  try {
    return existsSync(STATE_FILE) ? (JSON.parse(readFileSync(STATE_FILE, 'utf8')) as TotpState) : { steps: {} };
  } catch {
    return { steps: {} };
  }
};
const writeState = (s: TotpState) => writeFileSync(STATE_FILE, JSON.stringify(s));

export async function freshTotp(secret: string): Promise<string> {
  for (;;) {
    const st = readState();
    const last = st.steps[secret] ?? 0;
    const now = Math.floor(Date.now() / 30_000);
    // "now" com folga de 3 s antes de virar; senão "now + 1" (a API aceita ±1 passo)
    const secsLeft = 30 - ((Date.now() / 1000) % 30);
    const step = now > last && secsLeft > 3 ? now : now + 1 > last ? now + 1 : null;
    if (step !== null) {
      st.steps[secret] = step;
      writeState(st);
      return totp(secret, step);
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
}
/** Marca como usado (ex.: alguém entrou com o código fora dos testes e a API recusou). */
function burnStep(secret: string) {
  const st = readState();
  st.steps[secret] = Math.max(st.steps[secret] ?? 0, Math.floor(Date.now() / 30_000) + 1);
  writeState(st);
}

/** Token de sessão do admin pela API (senha + 2FA), reaproveitado entre testes enquanto valer. */
export async function adminToken(request: APIRequestContext): Promise<string> {
  const cached = readState().adminToken;
  if (cached) {
    const me = await request.get(`${API}/api/v1/me`, { headers: auth(cached) });
    if (me.ok() && (await me.json()).data.role === 'admin') return cached;
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const r1 = await request.post(`${API}/api/v1/auth/login`, { data: { email: ADMIN.email, password: ADMIN.password } });
    expect(r1.status(), 'login do admin (rode "npm run seed" no backend)').toBe(200);
    const { mfaToken } = (await r1.json()).data;
    const r2 = await request.post(`${API}/api/v1/auth/mfa/verify`, { data: { mfaToken, code: await freshTotp(ADMIN.totpSecret) } });
    if (r2.status() === 200) {
      const token = (await r2.json()).data.token as string;
      writeState({ ...readState(), adminToken: token });
      return token;
    }
    burnStep(ADMIN.totpSecret);
  }
  throw new Error('Não consegui entrar como admin pela API (2FA recusado)');
}

/** Abre o app já logado com o token informado (sem passar pela tela de login). */
export async function useToken(page: Page, token: string) {
  await page.addInitScript((t) => window.localStorage.setItem('dmr.token', t), token);
}

/** Abre o painel já autenticado como admin. */
export async function openAdmin(page: Page, request: APIRequestContext, pathName = '/admin') {
  await useToken(page, await adminToken(request));
  await page.goto(pathName);
}
