import pg from 'pg';
import type { Logger } from 'pino';
import type { NetworkCache } from './network.js';

/**
 * A-04 — cada instância da API escuta `network_changed` numa conexão dedicada e recarrega a rede quando outra
 * instância grava linhas/paradas. Reconecta sozinha se a conexão cair. Devolve a função que para de escutar.
 */
export function listenNetworkChanges(connectionString: string, cache: NetworkCache, logger: Logger): () => Promise<void> {
  let client: pg.Client | null = null;
  let stopped = false;
  let retry: NodeJS.Timeout | null = null;

  const connect = async () => {
    if (stopped) return;
    const c = new pg.Client({ connectionString });
    client = c;
    c.on('error', (err) => {
      logger.warn({ err: err.message }, 'rede: conexão do LISTEN caiu; reconectando');
      schedule();
    });
    c.on('end', () => schedule());
    c.on('notification', (msg) => {
      // A própria instância já recarregou ao gravar
      if (msg.payload === String(process.pid)) return;
      cache.reload({ notify: false }).catch((err: unknown) => logger.error({ err }, 'rede: falha ao recarregar'));
    });
    try {
      await c.connect();
      await c.query('LISTEN network_changed');
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'rede: não consegui escutar network_changed');
      schedule();
    }
  };
  const schedule = () => {
    if (stopped || retry) return;
    client?.removeAllListeners();
    client?.end().catch(() => undefined);
    client = null;
    retry = setTimeout(() => {
      retry = null;
      void connect();
    }, 5000);
    retry.unref();
  };
  void connect();
  return async () => {
    stopped = true;
    if (retry) clearTimeout(retry);
    await client?.end().catch(() => undefined);
  };
}
