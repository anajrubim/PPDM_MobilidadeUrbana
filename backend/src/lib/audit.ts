import type { Request } from 'express';
import type { Logger } from 'pino';
import type { Queryable } from '../db/pool.js';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  entity: string;
  entityId?: string | number | null;
  details?: Record<string, unknown>;
  ip?: string | null;
}

// RF63 — nunca registrar estes campos, em nenhum nível
const SENSITIVE = /(pass|senha|token|secret|hash|totp|recovery)|^(code|number|numero|cardnumber)$/i;

function scrub(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => scrub(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? '[omitido]' : scrub(v, depth + 1)]),
  );
}

/**
 * RF63 — registra uma ação. Assíncrono e sem derrubar a requisição: falha só vai para o log.
 * Aguardar o retorno é opcional (os testes aguardam).
 */
export async function audit(db: Queryable, entry: AuditEntry, logger?: Logger): Promise<void> {
  try {
    await db.query('INSERT INTO audit_log (actor_id, action, entity, entity_id, details, ip) VALUES ($1, $2, $3, $4, $5, $6)', [
      entry.actorId,
      entry.action,
      entry.entity,
      entry.entityId == null ? null : String(entry.entityId),
      JSON.stringify(scrub(entry.details ?? {})),
      entry.ip ?? null,
    ]);
  } catch (err) {
    logger?.error({ err, action: entry.action }, 'falha ao gravar auditoria');
  }
}

export const clientIp = (req: Request): string | null => req.ip ?? null;
