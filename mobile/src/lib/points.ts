import type { PointsInfo } from './types';

/** US57 — progresso (0–1) dentro do nível atual. */
export function levelProgress(p: Pick<PointsInfo, 'points' | 'levels' | 'nextLevel'>): number {
  const sorted = [...p.levels].sort((a, b) => a.min - b.min);
  if (!sorted.length) return 0;
  const cur = [...sorted].reverse().find((l) => p.points >= l.min) ?? sorted[0]!;
  const next = sorted.find((l) => l.name === p.nextLevel);
  if (!next) return 1;
  return Math.max(0, Math.min(1, (p.points - cur.min) / (next.min - cur.min)));
}
