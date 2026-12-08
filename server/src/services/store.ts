import type { Db } from '../db/index.ts';
import { ApiError } from '../errors.ts';
import { fromCents, toCents } from '../money.ts';
import { getSettingsRow } from './settings.ts';
import { newId } from './promotions.ts';

export const STAFF_ROLES = [
  'Owner',
  'Store Manager',
  'Fulfillment Specialist',
  'Finance Analyst',
  'Support Agent',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export interface StaffDto {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  status: 'active' | 'invited';
  lastActive: string;
}

interface StaffRow {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  status: 'active' | 'invited';
  last_active: string;
}

const serializeStaff = (row: StaffRow): StaffDto => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  status: row.status,
  lastActive: row.last_active,
});

export function listStaff(db: Db): StaffDto[] {
  const rows = db
    .prepare("SELECT * FROM staff ORDER BY CASE role WHEN 'Owner' THEN 0 ELSE 1 END, name ASC")
    .all() as unknown as StaffRow[];
  return rows.map(serializeStaff);
}

export function inviteStaff(
  db: Db,
  input: { name: string; email: string; role: StaffRole },
  now: Date
): StaffDto {
  if (input.role === 'Owner') {
    throw ApiError.validation('A store can only have one Owner.');
  }
  const existing = db
    .prepare('SELECT id FROM staff WHERE email = ? COLLATE NOCASE')
    .get(input.email.trim()) as { id: string } | undefined;
  if (existing) throw ApiError.conflict(`A teammate with ${input.email} already exists.`);

  const id = newId('stf');
  db.prepare(
    `INSERT INTO staff (id, name, email, role, status, last_active, created_at)
     VALUES (?, ?, ?, ?, 'invited', ?, ?)`
  ).run(
    id,
    input.name.trim(),
    input.email.trim().toLowerCase(),
    input.role,
    'Invite sent just now',
    now.toISOString()
  );
  return serializeStaff(db.prepare('SELECT * FROM staff WHERE id = ?').get(id) as unknown as StaffRow);
}

export function updateStaffRole(db: Db, id: string, role: StaffRole): StaffDto {
  const row = db.prepare('SELECT * FROM staff WHERE id = ?').get(id) as StaffRow | undefined;
  if (!row) throw ApiError.notFound('Staff member', id);
  if (row.role === 'Owner') {
    throw ApiError.validation('The store Owner role cannot be changed.');
  }
  if (role === 'Owner') {
    throw ApiError.conflict('Ownership transfer is not supported in this build.');
  }
  db.prepare('UPDATE staff SET role = ? WHERE id = ?').run(role, id);
  return serializeStaff(db.prepare('SELECT * FROM staff WHERE id = ?').get(id) as unknown as StaffRow);
}

export function removeStaff(db: Db, id: string): void {
  const row = db.prepare('SELECT * FROM staff WHERE id = ?').get(id) as StaffRow | undefined;
  if (!row) throw ApiError.notFound('Staff member', id);
  if (row.role === 'Owner') throw ApiError.validation('The store Owner cannot be removed.');
  db.prepare('DELETE FROM staff WHERE id = ?').run(id);
}

export interface ShippingZoneDto {
  id: string;
  name: string;
  regions: string;
  standardRate: number;
  expressRate: number;
  estimatedDays: string;
  enabled: boolean;
}

interface ShippingZoneRow {
  id: string;
  name: string;
  regions: string;
  standard_rate_cents: number;
  express_rate_cents: number;
  estimated_days: string;
  enabled: number;
}

const serializeZone = (row: ShippingZoneRow): ShippingZoneDto => ({
  id: row.id,
  name: row.name,
  regions: row.regions,
  standardRate: fromCents(row.standard_rate_cents),
  expressRate: fromCents(row.express_rate_cents),
  estimatedDays: row.estimated_days,
  enabled: Boolean(row.enabled),
});

export function listShippingZones(db: Db): ShippingZoneDto[] {
  const rows = db.prepare('SELECT * FROM shipping_zones ORDER BY name ASC').all() as unknown as ShippingZoneRow[];
  return rows.map(serializeZone);
}

export interface ShippingZoneInput {
  name: string;
  regions: string;
  standardRate: number;
  expressRate: number;
  estimatedDays: string;
  enabled: boolean;
}

export function createShippingZone(db: Db, input: ShippingZoneInput): ShippingZoneDto {
  const id = newId('zone');
  db.prepare(
    `INSERT INTO shipping_zones (id, name, regions, standard_rate_cents, express_rate_cents,
       estimated_days, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.name.trim(),
    input.regions.trim(),
    toCents(input.standardRate),
    toCents(input.expressRate),
    input.estimatedDays.trim(),
    input.enabled ? 1 : 0
  );
  return serializeZone(
    db.prepare('SELECT * FROM shipping_zones WHERE id = ?').get(id) as unknown as ShippingZoneRow
  );
}

export function updateShippingZone(
  db: Db,
  id: string,
  input: ShippingZoneInput
): ShippingZoneDto {
  const row = db.prepare('SELECT * FROM shipping_zones WHERE id = ?').get(id) as
    | ShippingZoneRow
    | undefined;
  if (!row) throw ApiError.notFound('Shipping zone', id);
  db.prepare(
    `UPDATE shipping_zones SET name = ?, regions = ?, standard_rate_cents = ?,
       express_rate_cents = ?, estimated_days = ?, enabled = ? WHERE id = ?`
  ).run(
    input.name.trim(),
    input.regions.trim(),
    toCents(input.standardRate),
    toCents(input.expressRate),
    input.estimatedDays.trim(),
    input.enabled ? 1 : 0,
    id
  );
  return serializeZone(
    db.prepare('SELECT * FROM shipping_zones WHERE id = ?').get(id) as unknown as ShippingZoneRow
  );
}

export interface AlertDto {
  id: string;
  createdAt: string;
  kind: string;
  tone: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  href?: string;
  read: boolean;
  readAt?: string;
}

interface AlertRow {
  id: string;
  created_at: string;
  kind: string;
  tone: AlertDto['tone'];
  title: string;
  detail: string;
  href: string | null;
  read_at: string | null;
}

const serializeAlert = (row: AlertRow): AlertDto => ({
  id: row.id,
  createdAt: row.created_at,
  kind: row.kind,
  tone: row.tone,
  title: row.title,
  detail: row.detail,
  href: row.href ?? undefined,
  read: row.read_at !== null,
  readAt: row.read_at ?? undefined,
});

/**
 * Alerts are derived from live store state (pipeline counts, stock levels,
 * payout state) and persisted so read state survives reloads.
 */
export function syncAlerts(db: Db, now: Date): AlertDto[] {
  const ts = now.toISOString();
  const toFulfill = db
    .prepare("SELECT COUNT(*) AS count FROM orders WHERE status = 'to_fulfill'")
    .get() as { count: number };
  const refunds = db
    .prepare("SELECT COUNT(*) AS count FROM orders WHERE status = 'refund_requested'")
    .get() as { count: number };
  const lowStock = db
    .prepare(
      "SELECT COUNT(*) AS count FROM products WHERE status = 'active' AND stock <= low_stock_threshold AND stock > 0"
    )
    .get() as { count: number };
  const outOfStock = db
    .prepare('SELECT COUNT(*) AS count FROM products WHERE stock <= 0')
    .get() as { count: number };
  const payout = db
    .prepare("SELECT reference, arrival_date FROM payouts WHERE status = 'in_transit' ORDER BY arrival_date ASC LIMIT 1")
    .get() as { reference: string; arrival_date: string } | undefined;

  const candidates: Omit<AlertDto, 'read' | 'readAt'>[] = [];
  if (Number(toFulfill.count) > 0) {
    candidates.push({
      id: 'alert-to-fulfill',
      createdAt: ts,
      kind: 'fulfillment',
      tone: 'warning',
      title: 'Orders awaiting dispatch',
      detail: `${toFulfill.count} paid order(s) are ready to be shipped.`,
      href: '/orders?status=to_fulfill',
    });
  }
  if (Number(refunds.count) > 0) {
    candidates.push({
      id: 'alert-refunds',
      createdAt: ts,
      kind: 'refund',
      tone: 'critical',
      title: 'Refund requests need review',
      detail: `${refunds.count} customer refund request(s) are pending a decision.`,
      href: '/orders?status=refund_requested',
    });
  }
  if (Number(lowStock.count) + Number(outOfStock.count) > 0) {
    candidates.push({
      id: 'alert-stock',
      createdAt: ts,
      kind: 'inventory',
      tone: 'warning',
      title: 'Inventory running low',
      detail: `${lowStock.count} SKU(s) at or below threshold · ${outOfStock.count} out of stock.`,
      href: '/products?status=low_stock',
    });
  }
  if (payout) {
    candidates.push({
      id: `alert-payout-${payout.reference}`,
      createdAt: ts,
      kind: 'payout',
      tone: 'info',
      title: 'Payout in transit',
      detail: `${payout.reference} is expected to land on ${payout.arrival_date}.`,
      href: '/finance',
    });
  }

  // Drop alerts that no longer apply, keeping read state for the survivors.
  const keepIds = candidates.map((alert) => alert.id);
  if (keepIds.length === 0) {
    db.exec('DELETE FROM alerts;');
  } else {
    const placeholders = keepIds.map(() => '?').join(', ');
    db.prepare(`DELETE FROM alerts WHERE id NOT IN (${placeholders})`).run(...keepIds);
  }

  for (const alert of candidates) {
    db.prepare(
      `INSERT INTO alerts (id, created_at, kind, tone, title, detail, href, read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind, tone = excluded.tone, title = excluded.title,
         detail = excluded.detail, href = excluded.href`
    ).run(alert.id, alert.createdAt, alert.kind, alert.tone, alert.title, alert.detail, alert.href ?? null);
  }

  return listAlerts(db);
}

export function listAlerts(db: Db): AlertDto[] {
  const rows = db
    .prepare(
      `SELECT * FROM alerts
        ORDER BY CASE tone WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, id ASC`
    )
    .all() as unknown as AlertRow[];
  return rows.map(serializeAlert);
}

export function markAlertsRead(db: Db, ids: string[] | 'all', now: Date): AlertDto[] {
  const ts = now.toISOString();
  if (ids === 'all') {
    db.prepare('UPDATE alerts SET read_at = ? WHERE read_at IS NULL').run(ts);
  } else if (ids.length > 0) {
    const placeholders = ids.map(() => '?').join(', ');
    db.prepare(`UPDATE alerts SET read_at = ? WHERE id IN (${placeholders})`).run(ts, ...ids);
  }
  return listAlerts(db);
}

export function storeSummary(db: Db): {
  storeName: string;
  storefrontLive: boolean;
  currency: string;
  timezone: string;
  staffCount: number;
  zonesCount: number;
} {
  const settings = getSettingsRow(db);
  const staff = db.prepare('SELECT COUNT(*) AS count FROM staff').get() as { count: number };
  const zones = db.prepare('SELECT COUNT(*) AS count FROM shipping_zones').get() as { count: number };
  return {
    storeName: settings.store_name,
    storefrontLive: Boolean(settings.storefront_live),
    currency: settings.currency,
    timezone: settings.timezone,
    staffCount: Number(staff.count),
    zonesCount: Number(zones.count),
  };
}
