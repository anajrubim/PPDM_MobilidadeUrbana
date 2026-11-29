import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { Deps } from '../../app.js';
import { requireAdmin } from '../../lib/auth.js';
import type { Services } from '../realtime/services.js';
import type { NetworkCache } from '../transit/network.js';
import { csvImportRoutes } from './csv-import.js';
import { adminLineRoutes } from './lines.js';
import { adminModerationRoutes } from './moderation.js';
import { adminOperationRoutes } from './operations.js';
import { adminQrRoutes } from './qr.js';
import { adminReportRoutes } from './reports.js';

/** B-01 — /api/v1/admin: só administradores com 2FA ativo, com limite de requisições próprio. */
export function adminRoutes(deps: Deps, cache: NetworkCache, services: Services): Router {
  const r = Router();
  r.use(requireAdmin);
  r.use(
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skip: () => deps.config.NODE_ENV === 'test',
      keyGenerator: (req) => `admin:${req.user!.id}`,
      handler: (_req, res) =>
        res.status(429).json({ error: { code: 'rate_limited', message: 'Muitas ações seguidas no painel. Aguarde um instante.' } }),
    }),
  );
  r.use(adminQrRoutes(deps, cache));
  r.use(adminLineRoutes(deps, cache));
  r.use(csvImportRoutes(deps, cache));
  r.use(adminOperationRoutes(deps, cache, services.alerts));
  r.use(adminReportRoutes(deps, cache));
  r.use(adminModerationRoutes(deps, cache));
  return r;
}
