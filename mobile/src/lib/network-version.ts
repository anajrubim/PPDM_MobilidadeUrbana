import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiSession } from './api';
import { queryClient } from './query';

/**
 * A-04 — quando o admin muda a rede (linhas, paradas, importação CSV), a API sobe a versão. O app compara com a última
 * vista e, se mudou, recarrega linhas/paradas/planos e marca o download offline como desatualizado.
 */
const KEY = 'dmr.network.version';
const STALE_KEY = 'dmr.offline.stale';
let known: number | null = null;
let loading: Promise<void> | null = null;

export function shouldRefresh(previous: number | null, current: number): boolean {
  return previous !== null && current !== previous;
}

async function load() {
  const v = Number(await AsyncStorage.getItem(KEY).catch(() => null));
  known = Number.isFinite(v) && v > 0 ? v : null;
}

export async function observeNetworkVersion(v: number): Promise<void> {
  if (known === null) await (loading ??= load());
  if (known === v) return;
  const refresh = shouldRefresh(known, v);
  known = v;
  await AsyncStorage.setItem(KEY, String(v)).catch(() => undefined);
  if (!refresh) return;
  await AsyncStorage.setItem(STALE_KEY, '1').catch(() => undefined);
  for (const k of ['lines', 'stops', 'plan', 'network', 'routes']) void queryClient.invalidateQueries({ queryKey: [k] });
}

export const offlineStale = {
  get: async () => (await AsyncStorage.getItem(STALE_KEY).catch(() => null)) === '1',
  clear: () => AsyncStorage.removeItem(STALE_KEY).catch(() => undefined),
};

apiSession.onNetworkVersion((v) => void observeNetworkVersion(v));
