import path from 'node:path';

export interface ServerConfig {
  port: number;
  host: string;
  /** SQLite database file. `:memory:` keeps everything in RAM (used by tests). */
  databaseFile: string;
  /** Comma separated list of allowed origins, or `*` for any origin. */
  corsOrigin: string;
  /** When set, every /api request must send `x-api-key` with this value. */
  apiKey: string | null;
  /** Allows POST /api/v1/admin/reset to wipe and reseed the demo store. */
  allowAdminReset: boolean;
  /** Seeds the database on boot when it is empty. */
  autoSeed: boolean;
}

function flag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const port = Number(process.env.PORT ?? 4000);
  return {
    port: Number.isFinite(port) ? port : 4000,
    host: process.env.HOST ?? '0.0.0.0',
    databaseFile:
      process.env.DATABASE_FILE ??
      path.join(process.cwd(), 'data', 'mercato.sqlite'),
    corsOrigin: process.env.CORS_ORIGIN ?? '*',
    apiKey: process.env.API_KEY?.trim() ? process.env.API_KEY.trim() : null,
    allowAdminReset: flag(process.env.ALLOW_ADMIN_RESET, true),
    autoSeed: flag(process.env.AUTO_SEED, true),
    ...overrides,
  };
}
