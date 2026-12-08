import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { isDatabaseEmpty, openDatabase } from './db/index.ts';
import { seedDatabase } from './db/seed.ts';

const config = loadConfig();

if (config.databaseFile !== ':memory:') {
  fs.mkdirSync(path.dirname(config.databaseFile), { recursive: true });
}

const db = openDatabase(config.databaseFile);
if (config.autoSeed && isDatabaseEmpty(db)) {
  seedDatabase(db);
  console.log('[api] seeded demo store into', config.databaseFile);
}

const app = createApp({ db, config });

const server = app.listen(config.port, config.host, () => {
  console.log('');
  console.log('  Mercato merchant API');
  console.log(`  ➜  REST      http://localhost:${config.port}/api/v1`);
  console.log(`  ➜  Docs      http://localhost:${config.port}/docs`);
  console.log(`  ➜  OpenAPI   http://localhost:${config.port}/openapi.json`);
  console.log(`  ➜  Health    http://localhost:${config.port}/health`);
  console.log(`  ➜  SQLite    ${config.databaseFile}`);
  console.log('');
});

function shutdown(signal: string): void {
  console.log(`[api] received ${signal}, shutting down…`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
