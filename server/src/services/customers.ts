import type { Db } from '../db/index.ts';
import { parseJson } from '../db/index.ts';
import { ApiError } from '../errors.ts';
import { fromCents } from '../money.ts';
import { newId } from './promotions.ts';

export type CustomerSegment = 'VIP' | 'Returning' | 'New' | 'At Risk';

export interface CustomerDto {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  segment: CustomerSegment;
  tags: string[];
  notes: string;
  joinedAt: string;
  historicalOrders: number;
  historicalSpend: number;
  lastOrderAt: string | null;
}

export interface CustomerRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  segment: CustomerSegment;
  tags: string;
  notes: string;
  joined_at: string;
  historical_orders: number;
  historical_spend_cents: number;
  last_order_at: string | null;
}

export function serializeCustomer(row: CustomerRow): CustomerDto {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    city: row.city,
    country: row.country,
    segment: row.segment,
    tags: parseJson<string[]>(row.tags, []),
    notes: row.notes,
    joinedAt: row.joined_at,
    historicalOrders: Number(row.historical_orders),
    historicalSpend: fromCents(row.historical_spend_cents),
    lastOrderAt: row.last_order_at,
  };
}

export interface CustomerQuery {
  segment?: CustomerSegment;
  search?: string;
  page: number;
  pageSize: number;
  sort?: 'recent' | 'spend_desc' | 'orders_desc' | 'name_asc';
}

const CUSTOMER_SORT_SQL: Record<NonNullable<CustomerQuery['sort']>, string> = {
  recent: 'COALESCE(last_order_at, joined_at) DESC',
  spend_desc: 'historical_spend_cents DESC',
  orders_desc: 'historical_orders DESC',
  name_asc: 'name COLLATE NOCASE ASC',
};

export function listCustomers(
  db: Db,
  query: CustomerQuery
): { data: CustomerDto[]; total: number; page: number; pageSize: number } {
  const where: string[] = ['1 = 1'];
  const params: (string | number)[] = [];
  if (query.segment) {
    where.push('segment = ?');
    params.push(query.segment);
  }
  if (query.search) {
    where.push('(name LIKE ? OR email LIKE ? OR city LIKE ? OR country LIKE ? OR tags LIKE ?)');
    const term = `%${query.search}%`;
    params.push(term, term, term, term, term);
  }
  const whereSql = where.join(' AND ');
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS count FROM customers WHERE ${whereSql}`)
    .get(...params) as { count: number };
  const rows = db
    .prepare(
      `SELECT * FROM customers WHERE ${whereSql} ORDER BY ${
        CUSTOMER_SORT_SQL[query.sort ?? 'recent']
      } LIMIT ? OFFSET ?`
    )
    .all(...params, query.pageSize, (query.page - 1) * query.pageSize) as unknown as CustomerRow[];
  return {
    data: rows.map(serializeCustomer),
    total: Number(totalRow.count),
    page: query.page,
    pageSize: query.pageSize,
  };
}

export function getCustomerRow(db: Db, id: string): CustomerRow | undefined {
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as CustomerRow | undefined;
}

export function getCustomer(db: Db, id: string): CustomerDto {
  const row = getCustomerRow(db, id);
  if (!row) throw ApiError.notFound('Customer', id);
  return serializeCustomer(row);
}

export interface CustomerInput {
  name: string;
  email: string;
  phone?: string;
  city?: string;
  country?: string;
  segment?: CustomerSegment;
  tags?: string[];
  notes?: string;
}

function assertUniqueEmail(db: Db, email: string, excludeId?: string): void {
  const row = db
    .prepare('SELECT id FROM customers WHERE email = ? COLLATE NOCASE')
    .get(email.trim()) as { id: string } | undefined;
  if (row && row.id !== excludeId) {
    throw ApiError.conflict(`Customer with email "${email}" already exists.`);
  }
}

export function createCustomer(db: Db, input: CustomerInput, now: Date): CustomerDto {
  assertUniqueEmail(db, input.email);
  const id = newId('cust');
  const ts = now.toISOString();
  db.prepare(
    `INSERT INTO customers (id, name, email, phone, city, country, segment, tags, notes,
       joined_at, historical_orders, historical_spend_cents, last_order_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
  ).run(
    id,
    input.name.trim(),
    input.email.trim().toLowerCase(),
    input.phone?.trim() ?? '',
    input.city?.trim() ?? '',
    input.country?.trim() ?? '',
    input.segment ?? 'New',
    JSON.stringify(input.tags ?? []),
    input.notes?.trim() ?? '',
    ts,
    ts
  );
  return getCustomer(db, id);
}

export function updateCustomer(
  db: Db,
  id: string,
  input: CustomerInput,
  now: Date
): CustomerDto {
  const row = getCustomerRow(db, id);
  if (!row) throw ApiError.notFound('Customer', id);
  assertUniqueEmail(db, input.email, id);
  void now;
  db.prepare(
    `UPDATE customers SET name = ?, email = ?, phone = ?, city = ?, country = ?, segment = ?,
       tags = ?, notes = ? WHERE id = ?`
  ).run(
    input.name.trim(),
    input.email.trim().toLowerCase(),
    input.phone?.trim() ?? '',
    input.city?.trim() ?? '',
    input.country?.trim() ?? '',
    input.segment ?? row.segment,
    JSON.stringify(input.tags ?? parseJson<string[]>(row.tags, [])),
    input.notes !== undefined ? input.notes : row.notes,
    id
  );
  return getCustomer(db, id);
}

export function listCustomerOrders(db: Db, customerId: string): { id: string }[] {
  const row = getCustomerRow(db, customerId);
  if (!row) throw ApiError.notFound('Customer', customerId);
  const rows = db
    .prepare('SELECT id FROM orders WHERE customer_id = ? ORDER BY created_at DESC')
    .all(customerId) as unknown as { id: string }[];
  return rows;
}
