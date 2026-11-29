import { useSyncExternalStore } from 'react';

/**
 * US43/D-03 — economia de dados. Estado global simples (as Preferências ligam/desligam) para o cache e o mapa lerem
 * sem depender do provedor de preferências.
 */
let enabled = false;
const listeners = new Set<() => void>();

export const dataSaver = {
  isOn: () => enabled,
  set(v: boolean) {
    if (v === enabled) return;
    enabled = v;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

export function useDataSaver(): boolean {
  return useSyncExternalStore(dataSaver.subscribe, dataSaver.isOn, dataSaver.isOn);
}

/** Intervalos de atualização com economia: "ao vivo" a cada 15 s (não 5–10 s); o resto no mínimo a cada 60 s. */
export const SAVER_LIVE_MS = 15_000;
export const SAVER_OTHER_MS = 60_000;
/** Dados considerados frescos por mais tempo (menos recargas ao voltar à tela). */
export const SAVER_STALE_MS = 5 * 60_000;

export function saverInterval(ms: number | false | undefined, on: boolean): number | false | undefined {
  if (!on || !ms) return ms;
  if (ms < SAVER_LIVE_MS) return SAVER_LIVE_MS;
  return Math.max(ms, SAVER_OTHER_MS);
}

/** Estimativa de bytes evitados (H-06): requisições a menos × tamanho médio da resposta. */
export function estimateSavedBytes(normalMs: number, savedMs: number, minutes: number, avgBytes: number): number {
  const per = (ms: number) => (minutes * 60_000) / ms;
  return Math.max(0, Math.round((per(normalMs) - per(savedMs)) * avgBytes));
}
