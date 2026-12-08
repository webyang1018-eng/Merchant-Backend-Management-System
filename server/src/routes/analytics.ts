import { Router } from 'express';
import type { Ctx } from './types.ts';
import { parseWith } from '../middleware/common.ts';
import { buildOverview } from '../services/analytics.ts';
import { parseWith as parse } from '../middleware/common.ts';
import { overviewQuerySchema } from '../validation/schemas.ts';

export function createAnalyticsRouter({ db, now }: Ctx): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const { range } = parse(overviewQuerySchema, req.query);
    res.json(buildOverview(db, range, now()));
  });

  router.get('/kpis', (req, res) => {
    const { range } = parseWith(overviewQuerySchema, req.query);
    const overview = buildOverview(db, range, now());
    res.json({ range, from: overview.from, to: overview.to, ...overview.kpis });
  });

  return router;
}
