import type { Db } from '../db/index.ts';
import { ApiError } from '../errors.ts';
import { fromCents, toCents } from '../money.ts';
import { getSettingsRow } from './settings.ts';

export type PromotionType = 'percentage' | 'fixed' | 'free_shipping';
export type PromotionStatus = 'active' | 'scheduled' | 'paused' | 'expired';

export interface PromotionDto {
  id: string;
  code: string;
  title: string;
  type: PromotionType;
  value: number;
  minOrderAmount: number;
  usageCount: number;
  usageLimit: number | null;
  status: PromotionStatus;
  startsAt: string;
  endsAt: string;
}

interface PromotionRow {
  id: string;
  code: string;
  title: string;
  type: PromotionType;
  value_cents: number;
  percent_value: number;
  min_order_cents: number;
  usage_count: number;
  usage_limit: number | null;
  status: PromotionStatus;
  starts_at: string;
  ends_at: string;
}

/**
 * Derives the status a merchant should see from the validity window without
 * mutating the row (a paused coupon always stays paused).
 */
export function effectiveStatus(
  row: Pick<PromotionRow, 'status' | 'starts_at' | 'ends_at'>,
  now?: Date
): PromotionStatus {
  if (!now || row.status === 'paused') return row.status;
  const today = now.toISOString().slice(0, 10);
  if (today > row.ends_at) return 'expired';
  if (today < row.starts_at) return 'scheduled';
  return 'active';
}

export function serializePromotion(row: PromotionRow, now?: Date): PromotionDto {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    type: row.type,
    value: row.type === 'percentage' ? Number(row.percent_value) : fromCents(row.value_cents),
    minOrderAmount: fromCents(row.min_order_cents),
    usageCount: Number(row.usage_count),
    usageLimit: row.usage_limit === null ? null : Number(row.usage_limit),
    status: effectiveStatus(row, now),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
  };
}

export function findPromotionRowByCode(db: Db, code: string): PromotionRow | undefined {
  return db
    .prepare('SELECT * FROM promotions WHERE code = ? COLLATE NOCASE')
    .get(code.trim()) as PromotionRow | undefined;
}

export function getPromotionRow(db: Db, id: string): PromotionRow | undefined {
  return db.prepare('SELECT * FROM promotions WHERE id = ?').get(id) as
    | PromotionRow
    | undefined;
}

export function listPromotions(db: Db, now?: Date): PromotionDto[] {
  const rows = db
    .prepare('SELECT * FROM promotions ORDER BY starts_at DESC, code ASC')
    .all() as unknown as PromotionRow[];
  return rows.map((row) => serializePromotion(row, now));
}

export function getPromotion(db: Db, id: string, now?: Date): PromotionDto {
  const row = getPromotionRow(db, id);
  if (!row) throw ApiError.notFound('Promotion', id);
  return serializePromotion(row, now);
}

export interface PromoEvaluation {
  promotion: PromotionDto;
  discount: number;
  adjustedShipping: number;
  freeShipping: boolean;
}

/**
 * Server-side counterpart of the console's `computePromoDiscount`, so a
 * discount can never be forged by the client.
 */
export function evaluatePromotion(
  db: Db,
  code: string | undefined | null,
  subtotal: number,
  shippingFee: number,
  now: Date
): PromoEvaluation | null {
  if (!code || !code.trim()) return null;
  const row = findPromotionRowByCode(db, code);
  if (!row) {
    throw ApiError.promoInvalid(`Promo code "${code.toUpperCase()}" does not exist.`, {
      kind: 'unknown',
      code: code.toUpperCase(),
    });
  }
  const promo = serializePromotion(row, now);
  if (promo.status !== 'active') {
    throw ApiError.promoInvalid(`Code ${promo.code} is currently ${promo.status}.`, {
      kind: 'inactive',
      code: promo.code,
      status: promo.status,
    });
  }
  const today = now.toISOString().slice(0, 10);
  if (today < promo.startsAt || today > promo.endsAt) {
    throw ApiError.promoInvalid(`Code ${promo.code} is outside its validity window.`, {
      kind: 'window',
      code: promo.code,
      startsAt: promo.startsAt,
      endsAt: promo.endsAt,
    });
  }
  if (promo.usageLimit !== null && promo.usageCount >= promo.usageLimit) {
    throw ApiError.promoInvalid(`Code ${promo.code} has reached its usage limit.`, {
      kind: 'limit',
      code: promo.code,
    });
  }
  if (subtotal < promo.minOrderAmount) {
    throw ApiError.promoInvalid(
      `Requires a minimum subtotal of ${promo.minOrderAmount.toFixed(2)}.`,
      { kind: 'min', minAmount: promo.minOrderAmount }
    );
  }

  if (promo.type === 'percentage') {
    const discount = Math.min(subtotal, Number(((subtotal * promo.value) / 100).toFixed(2)));
    return { promotion: promo, discount, adjustedShipping: shippingFee, freeShipping: false };
  }
  if (promo.type === 'fixed') {
    return {
      promotion: promo,
      discount: Math.min(promo.value, subtotal),
      adjustedShipping: shippingFee,
      freeShipping: false,
    };
  }
  return { promotion: promo, discount: 0, adjustedShipping: 0, freeShipping: true };
}

export function incrementPromotionUsage(db: Db, promotionId: string, now: string): void {
  db.prepare('UPDATE promotions SET usage_count = usage_count + 1 WHERE id = ?').run(promotionId);
  void now;
}

export interface PromotionInput {
  code: string;
  title: string;
  type: PromotionType;
  value: number;
  minOrderAmount: number;
  usageLimit: number | null;
  status: PromotionStatus;
  startsAt: string;
  endsAt: string;
}

export function createPromotion(db: Db, input: PromotionInput): PromotionDto {
  const existing = findPromotionRowByCode(db, input.code);
  if (existing) throw ApiError.conflict(`Promo code "${input.code.toUpperCase()}" already exists.`);
  const id = newId('promo');
  db.prepare(
    `INSERT INTO promotions (id, code, title, type, value_cents, percent_value, min_order_cents,
       usage_count, usage_limit, status, starts_at, ends_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
  ).run(
    id,
    input.code.trim().toUpperCase(),
    input.title.trim(),
    input.type,
    input.type === 'fixed' ? toCents(input.value) : 0,
    input.type === 'percentage' ? input.value : 0,
    toCents(input.minOrderAmount),
    input.usageLimit,
    input.status,
    input.startsAt,
    input.endsAt
  );
  return getPromotion(db, id);
}

export function updatePromotion(
  db: Db,
  id: string,
  input: PromotionInput
): PromotionDto {
  const row = getPromotionRow(db, id);
  if (!row) throw ApiError.notFound('Promotion', id);
  const duplicate = findPromotionRowByCode(db, input.code);
  if (duplicate && duplicate.id !== id) {
    throw ApiError.conflict(`Promo code "${input.code.toUpperCase()}" already exists.`);
  }
  db.prepare(
    `UPDATE promotions SET code = ?, title = ?, type = ?, value_cents = ?, percent_value = ?,
       min_order_cents = ?, usage_limit = ?, status = ?, starts_at = ?, ends_at = ?
     WHERE id = ?`
  ).run(
    input.code.trim().toUpperCase(),
    input.title.trim(),
    input.type,
    input.type === 'fixed' ? toCents(input.value) : 0,
    input.type === 'percentage' ? input.value : 0,
    toCents(input.minOrderAmount),
    input.usageLimit,
    input.status,
    input.startsAt,
    input.endsAt,
    id
  );
  return getPromotion(db, id);
}

export function togglePromotion(db: Db, id: string): PromotionDto {
  const row = getPromotionRow(db, id);
  if (!row) throw ApiError.notFound('Promotion', id);
  const next: PromotionStatus = row.status === 'active' ? 'paused' : 'active';
  db.prepare('UPDATE promotions SET status = ? WHERE id = ?').run(next, id);
  return getPromotion(db, id);
}

export function deletePromotion(db: Db, id: string): void {
  const row = getPromotionRow(db, id);
  if (!row) throw ApiError.notFound('Promotion', id);
  db.prepare('DELETE FROM promotions WHERE id = ?').run(id);
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function storeCurrency(db: Db): string {
  return getSettingsRow(db).currency;
}
