import { Router } from 'express';
import type { ServerConfig } from '../config.ts';
import type { Ctx } from './types.ts';
import { ApiError } from '../errors.ts';
import { transaction } from '../db/index.ts';
import { seedDatabase } from '../db/seed.ts';
import { openDatabase } from '../db/index.ts';
import { getMeta } from '../db/index.ts';

export function createAdminRouter({
  db,
  now,
  config,
}: Ctx & { config: ServerConfig }): Router {
  const router = Router();

  router.get('/status', (_req, res) => {
    const counts = {
      products: Number((db.prepare('SELECT COUNT(*) AS c FROM products').get() as { c: number }).c),
      orders: Number((db.prepare('SELECT COUNT(*) AS c FROM orders').get() as { c: number }).c),
      customers: Number((db.prepare('SELECT COUNT(*) AS c FROM customers').get() as { c: number }).c),
      promotions: Number((db.prepare('SELECT COUNT(*) AS c FROM promotions').get() as { c: number }).c),
    };
    res.json({
      schemaVersion: getMeta(db, 'schema_version'),
      seededAt: getMeta(db, 'seeded_at'),
      counts,
      writable: config.allowAdminReset,
    });
  });

  /** Wipes the demo store and reseeds it — mirrors the console's "Reset demo data". */
  router.post('/reset', (_req, res) => {
    if (!config.allowAdminReset) {
      throw new ApiError(
        403,
        'FORBIDDEN',
        'Admin reset is disabled. Set ALLOW_ADMIN_RESET=true to enable it.'
      );
    }
    transaction(db, () => seedDatabase(db, now()));
    res.json({ reset: true, seededAt: getMeta(db, 'seeded_at') });
  });

  void openDatabase;
  return router;
}
