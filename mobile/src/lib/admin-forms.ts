import type { AdminLineStop } from './admin-types';

/** B-04 — validação local do trajeto (mesmas regras da API). Devolve a mensagem do primeiro problema. */
export function routeStopsError(stops: Pick<AdminLineStop, 'stopId' | 'offsetMin'>[]): string | null {
  if (stops.length < 2) return 'A linha precisa de pelo menos 2 paradas';
  if (stops[0]!.offsetMin !== 0) return 'A primeira parada tem 0 minutos';
  for (let i = 1; i < stops.length; i++) {
    if (stops[i]!.stopId === stops[i - 1]!.stopId) return `Parada repetida em seguida (posição ${i + 1})`;
    if (stops[i]!.offsetMin < stops[i - 1]!.offsetMin) return `Os minutos precisam crescer ao longo do trajeto (posição ${i + 1})`;
  }
  return null;
}

/** Sugere os minutos de uma parada nova no fim: último + 2. */
export const nextOffset = (stops: Pick<AdminLineStop, 'offsetMin'>[]) => (stops.length ? stops.at(-1)!.offsetMin + 2 : 0);

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const HEX = /^#[0-9A-Fa-f]{6}$/;

export interface LineFormValues {
  code: string;
  name: string;
  origin: string;
  destination: string;
  serviceType: 'normal' | 'executivo' | 'noturno' | 'expresso';
  color: string;
  status: 'active' | 'inactive';
  headwayMin: string;
  firstDeparture: string;
  lastDeparture: string;
}

/** Erros por campo do formulário de linha. */
export function lineFormErrors(v: LineFormValues): Partial<Record<keyof LineFormValues, string>> {
  const e: Partial<Record<keyof LineFormValues, string>> = {};
  if (!/^[\p{L}\p{N}-]{1,10}$/u.test(v.code.trim())) e.code = 'Use até 10 letras, números ou hífen';
  if (v.name.trim().length < 2) e.name = 'Informe o nome';
  if (v.origin.trim().length < 2) e.origin = 'Informe a origem';
  if (v.destination.trim().length < 2) e.destination = 'Informe o destino';
  if (!HEX.test(v.color)) e.color = 'Cor no formato #RRGGBB';
  const h = Number(v.headwayMin);
  if (!Number.isInteger(h) || h < 2 || h > 240) e.headwayMin = 'Entre 2 e 240 minutos';
  if (!HHMM.test(v.firstDeparture)) e.firstDeparture = 'Use HH:MM';
  if (!HHMM.test(v.lastDeparture)) e.lastDeparture = 'Use HH:MM';
  else if (HHMM.test(v.firstDeparture) && v.lastDeparture < v.firstDeparture) e.lastDeparture = 'Depois da primeira saída';
  return e;
}

/** Converte "dd/mm/aaaa hh:mm" (fuso de São Paulo, -03:00) em ISO com offset. */
export function brDateTimeToIso(s: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [, d, mo, y, h, mi] = m;
  const iso = `${y}-${mo}-${d}T${h}:${mi}:00-03:00`;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  // Rejeita datas que "transbordam" (31/02)
  const back = new Date(t - 3 * 3600_000).toISOString();
  return back.slice(0, 10) === `${y}-${mo}-${d}` ? iso : null;
}

/** ISO → "dd/mm/aaaa hh:mm" no horário de São Paulo. */
export function isoToBr(iso: string): string {
  const d = new Date(Date.parse(iso) - 3 * 3600_000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** C-04 — período de N dias (inclusive) terminando hoje, em datas AAAA-MM-DD. */
export function periodRange(days: number, now = new Date()): { from: string; to: string } {
  return { from: isoDay(new Date(now.getTime() - (days - 1) * 86_400_000)), to: isoDay(now) };
}
