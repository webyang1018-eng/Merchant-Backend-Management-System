import type { Db } from '../db/index.ts';
import { getMeta, setMeta } from '../db/index.ts';
import { ApiError } from '../errors.ts';
import { fromCents, toCents } from '../money.ts';
import { getSettingsRow } from './settings.ts';
import { newId } from './promotions.ts';

export interface PayoutDto {
  id: string;
  reference: string;
  initiatedAt: string;
  arrivalDate: string;
  destination: string;
  method: 'Standard ACH' | 'Instant Transfer';
  grossAmount: number;
  fee: number;
  netAmount: number;
  status: 'paid' | 'in_transit' | 'processing';
}

interface PayoutRow {
  id: string;
  reference: string;
  initiated_at: string;
  arrival_date: string;
  destination: string;
  method: PayoutDto['method'];
  gross_cents: number;
  fee_cents: number;
  net_cents: number;
  status: PayoutDto['status'];
}

export interface LedgerDto {
  id: string;
  createdAt: string;
  type: 'charge' | 'refund' | 'payout';
  reference: string;
  description: string;
  gross: number;
  fee: number;
  net: number;
  status: 'settled' | 'pending';
}

interface LedgerRow {
  id: string;
  created_at: string;
  type: LedgerDto['type'];
  reference: string;
  description: string;
  gross_cents: number;
  fee_cents: number;
  net_cents: number;
  status: LedgerDto['status'];
}

const BALANCE_KEY = 'available_balance_cents';

export function getBalanceCents(db: Db): number {
  return Number(getMeta(db, BALANCE_KEY) ?? 0);
}

export function getBalance(db: Db): number {
  return fromCents(getBalanceCents(db));
}

/** Delta is expressed in cents; the balance never drops below zero. */
export function adjustBalanceCents(db: Db, deltaCents: number): number {
  const next = Math.max(0, getBalanceCents(db) + Math.trunc(deltaCents));
  setMeta(db, BALANCE_KEY, String(next));
  return next;
}

export function serializePayout(row: PayoutRow): PayoutDto {
  return {
    id: row.id,
    reference: row.reference,
    initiatedAt: row.initiated_at,
    arrivalDate: row.arrival_date,
    destination: row.destination,
    method: row.method,
    grossAmount: fromCents(row.gross_cents),
    fee: fromCents(row.fee_cents),
    netAmount: fromCents(row.net_cents),
    status: row.status,
  };
}

export function serializeLedger(row: LedgerRow): LedgerDto {
  return {
    id: row.id,
    createdAt: row.created_at,
    type: row.type,
    reference: row.reference,
    description: row.description,
    gross: fromCents(row.gross_cents),
    fee: fromCents(row.fee_cents),
    net: fromCents(row.net_cents),
    status: row.status,
  };
}

export function listPayouts(db: Db): PayoutDto[] {
  const rows = db
    .prepare('SELECT * FROM payouts ORDER BY initiated_at DESC')
    .all() as unknown as PayoutRow[];
  return rows.map(serializePayout);
}

export function listLedger(
  db: Db,
  type: 'all' | LedgerDto['type'],
  limit = 200
): LedgerDto[] {
  const rows =
    type === 'all'
      ? (db
          .prepare('SELECT * FROM ledger_entries ORDER BY created_at DESC LIMIT ?')
          .all(limit) as unknown as LedgerRow[])
      : (db
          .prepare('SELECT * FROM ledger_entries WHERE type = ? ORDER BY created_at DESC LIMIT ?')
          .all(type, limit) as unknown as LedgerRow[]);
  return rows.map(serializeLedger);
}

export function getFinanceSummary(db: Db): {
  availableBalance: number;
  pendingSettlement: number;
  inTransit: number;
  paidOut: number;
  paidOutCount: number;
  autoPayoutSchedule: 'daily' | 'weekly' | 'manual';
} {
  const pending = db
    .prepare(
      "SELECT COALESCE(SUM(net_cents), 0) AS net FROM ledger_entries WHERE type = 'charge' AND status = 'pending'"
    )
    .get() as { net: number };
  const inTransit = db
    .prepare(
      "SELECT COALESCE(SUM(net_cents), 0) AS net FROM payouts WHERE status IN ('processing','in_transit')"
    )
    .get() as { net: number };
  const paid = db
    .prepare("SELECT COALESCE(SUM(net_cents), 0) AS net, COUNT(*) AS count FROM payouts WHERE status = 'paid'")
    .get() as { net: number; count: number };

  return {
    availableBalance: getBalance(db),
    pendingSettlement: fromCents(Number(pending.net)),
    inTransit: fromCents(Number(inTransit.net)),
    paidOut: fromCents(Number(paid.net)),
    paidOutCount: Number(paid.count),
    autoPayoutSchedule: getSettingsRow(db).auto_payout_schedule,
  };
}

export function requestPayout(
  db: Db,
  amount: number,
  method: PayoutDto['method'],
  now: Date
): PayoutDto {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw ApiError.validation('Payout amount must be greater than zero.');
  }
  const amountCents = toCents(amount);
  const balance = getBalanceCents(db);
  if (amountCents > balance) {
    throw ApiError.insufficientFunds(
      `Requested ${fromCents(amountCents).toFixed(2)} but only ${fromCents(balance).toFixed(2)} is available.`,
      { requested: fromCents(amountCents), available: fromCents(balance) }
    );
  }

  const feeCents = method === 'Instant Transfer' ? Math.round(amountCents * 0.01) : 0;
  const netCents = amountCents - feeCents;
  const ts = now.toISOString();
  const arrival = new Date(now);
  if (method === 'Standard ACH') arrival.setUTCDate(arrival.getUTCDate() + 2);
  const destination = getSettingsRow(db).settlement_bank;
  const reference = `PO-${now.getUTCFullYear()}-${Math.floor(1200 + Math.random() * 8700)}`;
  const id = newId('po');

  db.prepare(
    `INSERT INTO payouts (id, reference, initiated_at, arrival_date, destination, method,
       gross_cents, fee_cents, net_cents, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing', ?)`
  ).run(
    id,
    reference,
    ts,
    arrival.toISOString().slice(0, 10),
    destination,
    method,
    amountCents,
    feeCents,
    netCents,
    ts
  );

  db.prepare(
    `INSERT INTO ledger_entries (id, created_at, type, reference, description, gross_cents,
       fee_cents, net_cents, status, order_id)
     VALUES (?, ?, 'payout', ?, ?, ?, ?, ?, 'pending', NULL)`
  ).run(
    newId('led'),
    ts,
    reference,
    `${method} withdrawal to ${destination}`,
    -amountCents,
    feeCents,
    -netCents
  );

  adjustBalanceCents(db, -amountCents);
  return serializePayout(
    db.prepare('SELECT * FROM payouts WHERE id = ?').get(id) as unknown as PayoutRow
  );
}

/** Advances a payout through processing → in_transit → paid (demo settlement cycle). */
export function advancePayout(
  db: Db,
  id: string,
  status: PayoutDto['status'],
  now: Date
): PayoutDto {
  const row = db.prepare('SELECT * FROM payouts WHERE id = ?').get(id) as
    | PayoutRow
    | undefined;
  if (!row) throw ApiError.notFound('Payout', id);
  const order: PayoutDto['status'][] = ['processing', 'in_transit', 'paid'];
  if (order.indexOf(status) < order.indexOf(row.status)) {
    throw ApiError.invalidTransition(
      `Payout ${row.reference} is ${row.status} and cannot go back to ${status}.`
    );
  }
  db.prepare('UPDATE payouts SET status = ? WHERE id = ?').run(status, id);
  if (status === 'paid') {
    db.prepare(
      "UPDATE ledger_entries SET status = 'settled' WHERE reference = ? AND type = 'payout'"
    ).run(row.reference);
  }
  void now;
  return serializePayout(
    db.prepare('SELECT * FROM payouts WHERE id = ?').get(id) as unknown as PayoutRow
  );
}

export function ledgerToCsv(entries: LedgerDto[]): string {
  const headers = ['Date', 'Type', 'Reference', 'Description', 'Gross', 'Fee', 'Net', 'Status'];
  const escape = (value: string | number) => {
    const str = String(value ?? '');
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  return [
    headers.join(','),
    ...entries.map((entry) =>
      [entry.createdAt, entry.type, entry.reference, entry.description, entry.gross, entry.fee, entry.net, entry.status]
        .map(escape)
        .join(',')
    ),
  ].join('\n');
}
