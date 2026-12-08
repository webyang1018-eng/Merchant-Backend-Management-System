import cors from 'cors';
import express, { type Express, Router } from 'express';
import type { ServerConfig } from './config.ts';
import type { Db } from './db/index.ts';
import { errorHandler, notFoundHandler, requireApiKey, requestLogger } from './middleware/common.ts';
import { createAdminRouter } from './routes/admin.ts';
import { createAnalyticsRouter } from './routes/analytics.ts';
import { createCustomersRouter } from './routes/customers.ts';
import { createFinanceRouter } from './routes/finance.ts';
import { createOrdersRouter } from './routes/orders.ts';
import { createProductsRouter } from './routes/products.ts';
import { createPromotionsRouter } from './routes/promotions.ts';
import { createStoreRouter } from './routes/store.ts';
import { openApiDocument } from './openapi.ts';
import { docsRouter } from './routes/docs.ts';
import { getMeta } from './db/index.ts';

export interface AppDeps {
  db: Db;
  config: ServerConfig;
  /** Injectable clock so tests can travel in time. */
  now?: () => Date;
}

export function createApp({ db, config, now = () => new Date() }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((o) => o.trim()),
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestLogger);

  const ctx = { db, now };

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      database: config.databaseFile === ':memory:' ? 'memory' : 'sqlite',
      seededAt: getMeta(db, 'seeded_at'),
      time: now().toISOString(),
    });
  });

  app.get('/openapi.json', (_req, res) => {
    res.json(openApiDocument);
  });

  const api = Router();
  api.use(requireApiKey(config));
  api.use('/overview', createAnalyticsRouter(ctx));
  api.use('/orders', createOrdersRouter(ctx));
  api.use('/products', createProductsRouter(ctx));
  api.use('/customers', createCustomersRouter(ctx));
  api.use('/promotions', createPromotionsRouter(ctx));
  api.use('/finance', createFinanceRouter(ctx));
  api.use('/store', createStoreRouter(ctx));
  api.use('/admin', createAdminRouter({ ...ctx, config }));
  app.use('/api/v1', api);

  app.use('/docs', docsRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
