/** Funções puras dos gráficos do painel (testadas). */

/** Teto "redondo" para o eixo Y (1, 2, 5 × 10^n). */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return n * exp;
}

/** Pontos (x, y) da série dentro da área do gráfico. */
export function linePoints(values: number[], w: number, h: number, max = niceMax(Math.max(0, ...values))): { x: number; y: number }[] {
  if (values.length === 0) return [];
  const step = values.length > 1 ? w / (values.length - 1) : 0;
  return values.map((v, i) => ({ x: values.length > 1 ? i * step : w / 2, y: h - (Math.max(0, v) / max) * h }));
}

/** Rótulo curto da data no eixo X: "05/11" ou, no celular, "5". */
export function shortDate(iso: string, compact: boolean): string {
  const [, m, d] = iso.split('-');
  return compact ? String(Number(d)) : `${d}/${m}`;
}

/** Quais índices recebem rótulo no eixo X (no máximo `max` rótulos). */
export function tickIndexes(n: number, max: number): number[] {
  if (n <= 0) return [];
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  const step = (n - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => Math.round(i * step));
}
