import Constants from 'expo-constants';
import { NativeModules, Platform } from 'react-native';
import { network } from './network';

/**
 * Endereço da API.
 * 1. EXPO_PUBLIC_API_URL, quando definido (ex.: servidor publicado ou https://localhost:3443).
 * 2. Navegador: o mesmo computador que serve a página, porta 3333 (3443 se a página estiver em HTTPS).
 * 3. Expo Go / build do Android Studio em modo debug: o computador que serve o JavaScript (Metro), porta 3333.
 * 4. APK sem Metro (release): 10.0.2.2:3333 — o "localhost" do PC visto de dentro do emulador.
 */
export function resolveApiUrl(opts: {
  env?: string | null;
  platform: string;
  location?: { protocol: string; hostname: string } | null;
  hostUri?: string | null;
  /** URL de onde o app nativo carregou o JavaScript (http://10.0.2.2:8081/... no debug; arquivo no release) */
  scriptUrl?: string | null;
}): string {
  if (opts.env) return opts.env.replace(/\/+$/, '');
  if (opts.platform === 'web' && opts.location) {
    const https = opts.location.protocol === 'https:';
    return `${https ? 'https' : 'http'}://${opts.location.hostname}:${https ? 3443 : 3333}`;
  }
  const fromScript = /^https?:\/\/([^/:]+)/.exec(opts.scriptUrl ?? '')?.[1];
  const host = opts.hostUri?.split(':')[0] || fromScript;
  return `http://${host || '10.0.2.2'}:3333`;
}

export const API_URL = resolveApiUrl({
  env: process.env.EXPO_PUBLIC_API_URL || (Constants.expoConfig?.extra?.apiUrl as string | undefined),
  platform: Platform.OS,
  location: typeof window !== 'undefined' && window.location ? window.location : null,
  hostUri: Constants.expoConfig?.hostUri,
  scriptUrl: (NativeModules.SourceCode as { scriptURL?: string } | undefined)?.scriptURL,
});

const DEVICE_LABEL = (() => {
  const os = Platform.OS === 'android' ? 'Android' : Platform.OS === 'ios' ? 'iPhone' : 'Navegador';
  // Cabeçalho HTTP só aceita ASCII no Android (OkHttp recusa "·" e acentos e a requisição falha)
  const model = (Constants.deviceName ?? '').replace(/[^A-Za-z0-9 ._()-]/g, '').slice(0, 40);
  return model && Platform.OS !== 'web'
    ? `${os} - ${model}`
    : os === 'Navegador'
      ? `Navegador${typeof navigator !== 'undefined' && /Android|iPhone/i.test(navigator.userAgent) ? ' (celular)' : ' (computador)'}`
      : os;
})();

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: { field: string; message: string }[];
  constructor(status: number, code: string, message: string, details?: { field: string; message: string }[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;
let onNetworkVersion: ((v: number) => void) | null = null;

export const apiSession = {
  setToken: (t: string | null) => {
    token = t;
  },
  getToken: () => token,
  onUnauthorized: (fn: () => void) => {
    onUnauthorized = fn;
  },
  /** A-04 — versão da rede (cabeçalho X-Network-Version): muda quando o admin altera linhas ou paradas. */
  onNetworkVersion: (fn: ((v: number) => void) | null) => {
    onNetworkVersion = fn;
  },
};

const TIMEOUT_MS = 15_000;

export async function request<T>(method: string, path: string, body?: unknown, tokenOverride?: string): Promise<T> {
  const json = await send(method, path, body, tokenOverride);
  return (json?.data ?? undefined) as T;
}

/** Resposta inteira ({ data, meta }) — para listas paginadas (ex.: histórico de viagens, US19). */
export async function requestPage<T, M>(path: string): Promise<{ data: T; meta: M }> {
  const json = await send('GET', path);
  return { data: json.data as T, meta: json.meta as M };
}

async function send(method: string, path: string, body?: unknown, tokenOverride?: string): Promise<{ data?: unknown; meta?: unknown }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const auth = tokenOverride ?? token;
  if (auth) headers.Authorization = `Bearer ${auth}`;
  // A-03 — rótulo do aparelho para a lista "Aparelhos conectados"
  headers['X-Device-Label'] = DEVICE_LABEL;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    // US27 — sem conexão: o app passa a mostrar os dados salvos
    network.reportFailure();
    throw new ApiError(0, 'network', `Sem conexão com o servidor (${API_URL}). Verifique se a API está rodando.`);
  } finally {
    clearTimeout(timer);
  }
  network.reportSuccess();
  const nv = Number(res.headers?.get?.('X-Network-Version'));
  if (Number.isFinite(nv) && nv > 0) onNetworkVersion?.(nv);
  if (res.status === 204) return {};
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Sessão expirada ou senha trocada em outro aparelho: volta para o login
    if (res.status === 401 && token && !tokenOverride) onUnauthorized?.();
    const e = json?.error ?? {};
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? `Erro ${res.status}`, e.details);
  }
  return json;
}

/** Envio de arquivos (multipart): fotos e CSV. */
export async function upload<T>(path: string, form: FormData, method = 'POST'): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', 'X-Device-Label': DEVICE_LABEL };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, { method, headers, body: form });
  } catch {
    network.reportFailure();
    throw new ApiError(0, 'network', 'Sem conexão com o servidor. Tente de novo quando a internet voltar.');
  }
  network.reportSuccess();
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json?.error ?? {};
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? `Erro ${res.status}`, e.details);
  }
  return json.data as T;
}

/** Baixa um recurso autenticado como texto ou blob (exportação de relatórios, folha de QR). */
export async function fetchAuthed(path: string): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_URL}/api/v1${path}`, { headers });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new ApiError(res.status, json?.error?.code ?? 'error', json?.error?.message ?? `Erro ${res.status}`);
  }
  return res;
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  put: <T>(p: string, b?: unknown) => request<T>('PUT', p, b ?? {}),
  patch: <T>(p: string, b?: unknown) => request<T>('PATCH', p, b ?? {}),
  del: <T>(p: string) => request<T>('DELETE', p),
  page: <T, M>(p: string) => requestPage<T, M>(p),
  /** Chamada com outro token (passo do 2FA no login). */
  withToken: (t: string) => ({
    get: <T>(p: string) => request<T>('GET', p, undefined, t),
    post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}, t),
  }),
};

/** Mensagem amigável para mostrar na tela. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const first = e.details?.[0];
    return first ? first.message : e.message;
  }
  return 'Algo deu errado. Tente novamente.';
}
