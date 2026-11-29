import { api } from './api';
import type { StopSummary } from './types';

/** US45 — conteúdo lido no QR do ponto (ou digitado): id da parada ou código impresso. */
export type StopQr = { kind: 'id'; id: number } | { kind: 'code'; code: string };

export function parseStopQr(raw: string): StopQr | null {
  const text = raw.trim();
  if (!text) return null;
  // mobilidade://stops/12
  const deep = /^mobilidade:\/\/stops\/(\d{1,9})\/?$/i.exec(text);
  if (deep) return { kind: 'id', id: Number(deep[1]) };
  // https://…/p/P001  (link público impresso no ponto)
  const link = /^https?:\/\/[^\s/]+(?:\/[^\s]*)?\/p\/([A-Za-z0-9-]{1,20})\/?(?:[?#].*)?$/.exec(text);
  if (link) return { kind: 'code', code: link[1]!.toUpperCase() };
  // https://…/stops/12 (link do app web)
  const web = /^https?:\/\/[^\s/]+(?:\/[^\s]*)?\/stops\/(\d{1,9})\/?(?:[?#].*)?$/.exec(text);
  if (web) return { kind: 'id', id: Number(web[1]) };
  // Código digitado: "P001"
  if (/^[A-Za-z]{1,4}-?\d{1,6}$/.test(text)) return { kind: 'code', code: text.replace('-', '').toUpperCase() };
  return null;
}

/** Descobre o id da parada a partir do código impresso. */
export async function resolveStopQr(qr: StopQr): Promise<number | null> {
  if (qr.kind === 'id') return qr.id;
  const list = await api.get<StopSummary[]>(`/stops?q=${encodeURIComponent(qr.code)}&limit=20`);
  return list.find((s) => s.code.toUpperCase() === qr.code)?.id ?? null;
}
