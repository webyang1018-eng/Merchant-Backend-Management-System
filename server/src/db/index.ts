import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL, SCHEMA_VERSION } from './schema.ts';

export type Db = DatabaseSync;

export function openDatabase(file: string): Db {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  const current = getMeta(db, 'schema_version');
  if (current === null) {
    setMeta(db, 'schema_version', String(SCHEMA_VERSION));
  }
  return db;
}

/** Runs `fn` inside a transaction and rolls back when it throws. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failures, surface the original error
    }
    throw error;
  }
}

export function getMeta(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function isDatabaseEmpty(db: Db): boolean {
  const row = db.prepare('SELECT COUNT(*) AS count FROM products').get() as { count: number };
  return Number(row.count) === 0;
}

/** Removes every business row but keeps the schema (used by tests and the admin reset endpoint). */
export function truncateAll(db: Db): void {
  const tables = [
    'order_events',
    'order_items',
    'ledger_entries',
    'payouts',
    'orders',
    'promotions',
    'customers',
    'products',
    'staff',
    'shipping_zones',
    'store_settings',
    'alerts',
  ];
  for (const table of tables) {
    db.exec(`DELETE FROM ${table};`);
  }
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value.trim() === '') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
