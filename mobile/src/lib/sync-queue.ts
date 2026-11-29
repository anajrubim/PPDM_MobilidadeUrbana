import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, ApiError } from './api';
import { network } from './network';

/**
 * US54/A-03 — fila de alterações feitas sem internet (favoritas, registro de viagem). Fica salva no aparelho e é
 * reenviada, na ordem, quando a conexão volta. Erros definitivos (4xx) descartam o item; falta de rede mantém.
 */
export interface QueuedChange {
  id: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  /** Chave de agrupamento: uma alteração nova com a mesma chave substitui a anterior (ex.: favoritar e desfavoritar). */
  key?: string;
  createdAt: string;
}

const KEY = 'dmr.sync.queue';
type Listener = (size: number) => void;
const listeners = new Set<Listener>();
let flushing: Promise<number> | null = null;

async function read(): Promise<QueuedChange[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]') as QueuedChange[];
  } catch {
    return [];
  }
}
async function write(list: QueuedChange[]) {
  await AsyncStorage.setItem(KEY, JSON.stringify(list)).catch(() => undefined);
  listeners.forEach((l) => l(list.length));
}

export const syncQueue = {
  async enqueue(change: Omit<QueuedChange, 'id' | 'createdAt'>): Promise<void> {
    const list = await read();
    const kept = change.key ? list.filter((c) => c.key !== change.key) : list;
    kept.push({ ...change, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, createdAt: new Date().toISOString() });
    await write(kept);
  },
  size: async () => (await read()).length,
  /** Reenvia tudo; devolve quantas alterações foram aplicadas. */
  flush(): Promise<number> {
    if (flushing) return flushing;
    flushing = (async () => {
      let applied = 0;
      let list = await read();
      while (list.length) {
        const c = list[0]!;
        try {
          if (c.method === 'DELETE') await api.del(c.path);
          else if (c.method === 'POST') await api.post(c.path, c.body);
          else if (c.method === 'PUT') await api.put(c.path, c.body);
          else await api.patch(c.path, c.body);
          applied++;
        } catch (e) {
          // Sem rede: para e tenta depois. Outro erro (ex.: linha removida): descarta o item
          if (e instanceof ApiError && e.status === 0) break;
        }
        list = list.slice(1);
        await write(list);
      }
      return applied;
    })().finally(() => {
      flushing = null;
    });
    return flushing;
  },
  clear: () => write([]),
  subscribe(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

/** Executa a alteração; sem rede, guarda na fila e devolve false (a tela já mostrou a mudança). */
export async function sendOrQueue(change: Omit<QueuedChange, 'id' | 'createdAt'>): Promise<boolean> {
  try {
    if (change.method === 'DELETE') await api.del(change.path);
    else if (change.method === 'POST') await api.post(change.path, change.body);
    else if (change.method === 'PUT') await api.put(change.path, change.body);
    else await api.patch(change.path, change.body);
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) {
      await syncQueue.enqueue(change);
      return false;
    }
    throw e;
  }
}

// Conexão voltou: reenvia a fila
network.subscribe(() => {
  if (network.isOnline()) void syncQueue.flush();
});
