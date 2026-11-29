import type { Queryable } from '../../db/pool.js';
import type { LatLng } from '../../lib/geo.js';

export type ServiceType = 'normal' | 'executivo' | 'noturno' | 'expresso';
export type LineStatus = 'active' | 'inactive';

export interface NetStop {
  id: number;
  code: string;
  name: string;
  lat: number;
  lng: number;
  /** US41 — zona tarifária da parada. */
  zoneId?: number | null;
}

export interface NetLineStop {
  stopId: number;
  seq: number;
  offsetMin: number;
}

export interface NetLine {
  id: number;
  code: string;
  name: string;
  origin: string;
  destination: string;
  mode: string;
  serviceType: ServiceType;
  status: LineStatus;
  color: string;
  headwayMin: number;
  firstDeparture: string;
  lastDeparture: string;
  shape: LatLng[];
  stops: NetLineStop[];
  /** US33 — linha excluída que tinha referências: fica arquivada (status inactive, some para o usuário). */
  archived?: boolean;
}

export interface Network {
  lines: NetLine[];
  lineById: Map<number, NetLine>;
  stops: Map<number, NetStop>;
  linesByStop: Map<number, NetLine[]>;
}

export function buildNetwork(lines: NetLine[], stops: NetStop[]): Network {
  const linesByStop = new Map<number, NetLine[]>();
  for (const line of lines) {
    line.stops.sort((a, b) => a.seq - b.seq);
    for (const ls of line.stops) {
      const list = linesByStop.get(ls.stopId) ?? [];
      // Uma linha circular passa duas vezes pela mesma parada: registra a linha uma única vez
      if (!list.some((l) => l.id === line.id)) list.push(line);
      linesByStop.set(ls.stopId, list);
    }
  }
  return {
    lines,
    lineById: new Map(lines.map((l) => [l.id, l])),
    stops: new Map(stops.map((s) => [s.id, s])),
    linesByStop,
  };
}

/** US38 — a mesma rede com algumas linhas fora de operação (manutenção): planejador e simulação as ignoram. */
export function maskLines(net: Network, ids: Set<number>): Network {
  if (!ids.size) return net;
  return buildNetwork(
    net.lines.map((l) => (ids.has(l.id) ? { ...l, status: 'inactive' as const, stops: [...l.stops] } : { ...l, stops: [...l.stops] })),
    [...net.stops.values()],
  );
}

interface LineRow {
  id: number;
  code: string;
  name: string;
  origin: string;
  destination: string;
  mode: string;
  service_type: ServiceType;
  status: LineStatus;
  color: string;
  headway_min: number;
  first_departure: string;
  last_departure: string;
  shape: LatLng[];
  archived_at: Date | null;
}
interface LineStopRow {
  line_id: number;
  stop_id: number;
  seq: number;
  offset_min: number;
}

/** Carrega a rede do banco. Fica em memória (NetworkCache) para responder rápido (RNF4). */
export async function loadNetwork(db: Queryable): Promise<Network> {
  const [lines, lineStops, stops] = await Promise.all([
    db.query<LineRow>(
      `SELECT id, code, name, origin, destination, mode, service_type, status, color,
              headway_min, first_departure, last_departure, shape, archived_at FROM lines ORDER BY code`,
    ),
    db.query<LineStopRow>('SELECT line_id, stop_id, seq, offset_min FROM line_stops'),
    db.query<NetStop>('SELECT id, code, name, lat, lng, zone_id AS "zoneId" FROM stops'),
  ]);
  const byLine = new Map<number, NetLineStop[]>();
  for (const r of lineStops.rows) {
    const list = byLine.get(r.line_id) ?? [];
    list.push({ stopId: r.stop_id, seq: r.seq, offsetMin: r.offset_min });
    byLine.set(r.line_id, list);
  }
  return buildNetwork(
    lines.rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      origin: r.origin,
      destination: r.destination,
      mode: r.mode,
      serviceType: r.service_type,
      status: r.archived_at ? 'inactive' : r.status,
      archived: r.archived_at !== null,
      color: r.color,
      headwayMin: r.headway_min,
      firstDeparture: r.first_departure,
      lastDeparture: r.last_departure,
      shape: r.shape,
      stops: byLine.get(r.id) ?? [],
    })),
    stops.rows,
  );
}

/**
 * Rede em memória (RNF4). A-04 — depois de qualquer escrita em linhas/paradas, `reload()` recarrega e incrementa
 * `version`; as outras instâncias da API recebem o NOTIFY `network_changed` e recarregam também (ver `listenNetworkChanges`).
 */
export class NetworkCache {
  private current: Promise<Network> | null = null;
  /** Versão da rede exposta em /health e no cabeçalho X-Network-Version: o app invalida o cache offline quando muda. */
  version = 1;
  constructor(private readonly db: Queryable) {}
  get(): Promise<Network> {
    if (!this.current) {
      const pending = loadNetwork(this.db);
      this.current = pending;
      // Falhou? Descarta para a próxima chamada tentar de novo (só se ainda for a carga vigente)
      pending.catch(() => {
        if (this.current === pending) this.current = null;
      });
    }
    return this.current;
  }
  invalidate(): void {
    this.current = null;
  }
  /** Recarrega já (sem esperar a próxima leitura) e avisa as outras instâncias. */
  async reload(opts: { notify?: boolean } = {}): Promise<Network> {
    this.current = null;
    this.version++;
    const net = await this.get();
    if (opts.notify !== false) await this.db.query("SELECT pg_notify('network_changed', $1)", [String(process.pid)]).catch(() => undefined);
    return net;
  }
}
