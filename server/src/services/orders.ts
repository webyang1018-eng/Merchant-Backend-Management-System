import type { Db } from '../db/index.ts';
import { parseJson } from '../db/index.ts';
import { ApiError } from '../errors.ts';
import { fromCents, toCents } from '../money.ts';
import { getSettings } from './settings.ts';
import {
  evaluatePromotion,
  findPromotionRowByCode,
  incrementPromotionUsage,
  newId,
} from './promotions.ts';
import { getCustomerRow } from './customers.ts';

export type OrderStatus =
  | 'pending_payment'
  | 'to_fulfill'
  | 'shipped'
  | 'delivered'
  | 'refund_requested'
  | 'refunded'
  | 'cancelled';

export const ORDER_STATUSES: OrderStatus[] = [
  'pending_payment',
  'to_fulfill',
  'shipped',
  'delivered',
  'refund_requested',
  'refunded',
  'cancelled',
];

export const SALES_CHANNELS = [
  'Online Store',
  'POS Retail',
  'Mobile App',
  'Wholesale B2B',
] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

export type PaymentMethod =
  | 'Visa •••• 4242'
  | 'Mastercard •••• 8910'
  | 'Apple Pay'
  | 'PayNow'
  | 'Bank Transfer';

export interface OrderItemDto {
  productId: string | null;
  sku: string;
  name: string;
  unitPrice: number;
  quantity: number;
  swatchColor: string;
}

export interface OrderEventDto {
  id: string;
  timestamp: string;
  title: string;
  detail?: string;
  type: 'status' | 'fulfillment' | 'payment' | 'note' | 'refund';
  actor?: string;
}

export interface OrderDto {
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  customerEmail: string;
  shippingAddress: string;
  channel: SalesChannel;
  paymentMethod: PaymentMethod;
  status: OrderStatus;
  items: OrderItemDto[];
  subtotal: number;
  discount: number;
  promoCode?: string;
  shippingFee: number;
  tax: number;
  total: number;
  carrier?: string;
  trackingNumber?: string;
  refundReason?: string;
  internalNote?: string;
  createdAt: string;
  updatedAt: string;
  events: OrderEventDto[];
}

interface OrderRow {
  id: string;
  order_number: string;
  customer_id: string | null;
  customer_name: string;
  customer_email: string;
  shipping_address: string;
  channel: SalesChannel;
  payment_method: string;
  status: OrderStatus;
  subtotal_cents: number;
  discount_cents: number;
  promo_code: string | null;
  shipping_fee_cents: number;
  tax_cents: number;
  total_cents: number;
  carrier: string | null;
  tracking_number: string | null;
  refund_reason: string | null;
  internal_note: string | null;
  created_at: string;
  updated_at: string;
}

interface OrderItemRow {
  order_id: string;
  product_id: string | null;
  sku: string;
  name: string;
  unit_price_cents: number;
  quantity: number;
  swatch_color: string;
}

interface OrderEventRow {
  id: string;
  order_id: string;
  timestamp: string;
  title: string;
  detail: string | null;
  type: OrderEventDto['type'];
  actor: string | null;
}

function hydrate(db: Db, rows: OrderRow[]): OrderDto[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(', ');
  const itemRows = db
    .prepare(
      `SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY position ASC`
    )
    .all(...ids) as unknown as OrderItemRow[];
  const eventRows = db
    .prepare(
      `SELECT * FROM order_events WHERE order_id IN (${placeholders}) ORDER BY timestamp ASC`
    )
    .all(...ids) as unknown as OrderEventRow[];

  const itemsByOrder = new Map<string, OrderItemDto[]>();
  for (const item of itemRows) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push({
      productId: item.product_id,
      sku: item.sku,
      name: item.name,
      unitPrice: fromCents(item.unit_price_cents),
      quantity: Number(item.quantity),
      swatchColor: item.swatch_color,
    });
    itemsByOrder.set(item.order_id, list);
  }

  const eventsByOrder = new Map<string, OrderEventDto[]>();
  for (const event of eventRows) {
    const list = eventsByOrder.get(event.order_id) ?? [];
    list.push({
      id: event.id,
      timestamp: event.timestamp,
      title: event.title,
      detail: event.detail ?? undefined,
      type: event.type,
      actor: event.actor ?? undefined,
    });
    eventsByOrder.set(event.order_id, list);
  }

  return rows.map((row) => ({
    id: row.id,
    orderNumber: row.order_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    shippingAddress: row.shipping_address,
    channel: row.channel,
    paymentMethod: row.payment_method as PaymentMethod,
    status: row.status,
    items: itemsByOrder.get(row.id) ?? [],
    subtotal: fromCents(row.subtotal_cents),
    discount: fromCents(row.discount_cents),
    promoCode: row.promo_code ?? undefined,
    shippingFee: fromCents(row.shipping_fee_cents),
    tax: fromCents(row.tax_cents),
    total: fromCents(row.total_cents),
    carrier: row.carrier ?? undefined,
    trackingNumber: row.tracking_number ?? undefined,
    refundReason: row.refund_reason ?? undefined,
    internalNote: row.internal_note ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    events: eventsByOrder.get(row.id) ?? [],
  }));
}

export interface OrderQuery {
  status?: OrderStatus | 'open' | 'refund_cancelled';
  channel?: SalesChannel;
  search?: string;
  page: number;
  pageSize: number;
  sort?: 'newest' | 'oldest' | 'total_desc' | 'total_asc';
}

const ORDER_SORT_SQL: Record<NonNullable<OrderQuery['sort']>, string> = {
  newest: 'created_at DESC',
  oldest: 'created_at ASC',
  total_desc: 'total_cents DESC',
  total_asc: 'total_cents ASC',
};

export function listOrders(
  db: Db,
  query: OrderQuery
): { data: OrderDto[]; total: number; page: number; pageSize: number } {
  const where: string[] = ['1 = 1'];
  const params: (string | number)[] = [];
  if (query.status === 'open') {
    where.push("status IN ('pending_payment','to_fulfill','shipped','refund_requested')");
  } else if (query.status === 'refund_cancelled') {
    where.push("status IN ('refund_requested','refunded','cancelled')");
  } else if (query.status) {
    where.push('status = ?');
    params.push(query.status);
  }
  if (query.channel) {
    where.push('channel = ?');
    params.push(query.channel);
  }
  if (query.search) {
    const term = `%${query.search}%`;
    where.push(
      `(order_number LIKE ? OR customer_name LIKE ? OR customer_email LIKE ?
        OR tracking_number LIKE ? OR promo_code LIKE ?)`
    );
    params.push(term, term, term, term, term);
  }
  const whereSql = where.join(' AND ');
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS count FROM orders WHERE ${whereSql}`)
    .get(...params) as { count: number };
  const rows = db
    .prepare(
      `SELECT * FROM orders WHERE ${whereSql} ORDER BY ${
        ORDER_SORT_SQL[query.sort ?? 'newest']
      } LIMIT ? OFFSET ?`
    )
    .all(...params, query.pageSize, (query.page - 1) * query.pageSize) as unknown as OrderRow[];
  return {
    data: hydrate(db, rows),
    total: Number(totalRow.count),
    page: query.page,
    pageSize: query.pageSize,
  };
}

export function getOrderRow(db: Db, id: string): OrderRow | undefined {
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as OrderRow | undefined;
}

export function getOrder(db: Db, id: string): OrderDto {
  const row = getOrderRow(db, id);
  if (!row) throw ApiError.notFound('Order', id);
  return hydrate(db, [row])[0];
}

function appendEvent(
  db: Db,
  orderId: string,
  event: Omit<OrderEventDto, 'id'>,
  now: Date
): void {
  db.prepare(
    `INSERT INTO order_events (id, order_id, timestamp, title, detail, type, actor, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId('ev'),
    orderId,
    event.timestamp,
    event.title,
    event.detail ?? null,
    event.type,
    event.actor ?? null,
    now.toISOString()
  );
}

const ACTOR = 'Elena Rostova';

export interface CreateOrderInput {
  customerId: string;
  items: { productId: string; quantity: number }[];
  channel: SalesChannel;
  paymentMethod: string;
  markPaid: boolean;
  promoCode?: string | null;
  shippingAddress?: string;
  shippingFee?: number;
  note?: string;
}

export interface PricedLine {
  productId: string;
  sku: string;
  name: string;
  unitPrice: number;
  quantity: number;
  swatchColor: string;
}

/**
 * Prices an order server-side: products, promo and tax always come from the
 * database, never from the request body.
 */
export function priceOrder(
  db: Db,
  items: { productId: string; quantity: number }[],
  promoCode: string | null | undefined,
  requestedShippingFee: number,
  now: Date
): {
  lines: PricedLine[];
  subtotal: number;
  discount: number;
  shippingFee: number;
  tax: number;
  total: number;
  promoCode?: string;
  promotionId?: string;
} {
  if (items.length === 0) throw ApiError.validation('An order needs at least one line item.');
  const settings = getSettings(db);
  const lines: PricedLine[] = [];
  const merged = new Map<string, number>();
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw ApiError.validation('Line item quantities must be positive integers.');
    }
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity);
  }

  for (const [productId, quantity] of merged) {
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as
      | {
          id: string;
          sku: string;
          name: string;
          price_cents: number;
          stock: number;
          swatch_color: string;
          status: string;
        }
      | undefined;
    if (!row) throw ApiError.notFound('Product', productId);
    if (row.status === 'archived') {
      throw ApiError.validation(`Product "${row.name}" is archived and cannot be sold.`);
    }
    if (Number(row.stock) < quantity) {
      throw ApiError.insufficientStock(
        `Only ${row.stock} unit(s) of "${row.name}" are in stock.`,
        { productId, sku: row.sku, available: Number(row.stock), requested: quantity }
      );
    }
    lines.push({
      productId: row.id,
      sku: row.sku,
      name: row.name,
      unitPrice: fromCents(row.price_cents),
      quantity,
      swatchColor: row.swatch_color,
    });
  }

  const subtotal = Number(lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0).toFixed(2));
  const baseShipping =
    subtotal >= settings.freeShippingThreshold ? 0 : Math.max(0, requestedShippingFee);
  const evaluation = evaluatePromotion(db, promoCode, subtotal, baseShipping, now);
  const discount = evaluation?.discount ?? 0;
  const shippingFee = evaluation?.adjustedShipping ?? baseShipping;
  const taxable = Math.max(0, subtotal - discount);
  const tax = Number(((taxable * settings.taxRate) / 100).toFixed(2));
  const total = Number((taxable + shippingFee + tax).toFixed(2));

  return {
    lines,
    subtotal,
    discount,
    shippingFee,
    tax,
    total,
    promoCode: evaluation?.promotion.code,
    promotionId: evaluation?.promotion.id,
  };
}

function insertOrderItems(db: Db, orderId: string, lines: PricedLine[]): void {
  lines.forEach((line, index) => {
    db.prepare(
      `INSERT INTO order_items (id, order_id, product_id, sku, name, unit_price_cents,
         quantity, swatch_color, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId('oi'),
      orderId,
      line.productId,
      line.sku,
      line.name,
      toCents(line.unitPrice),
      line.quantity,
      line.swatchColor,
      index
    );
  });
}

function nextOrderNumber(db: Db): string {
  const row = db
    .prepare("SELECT MAX(CAST(SUBSTR(order_number, 5) AS INTEGER)) AS max_num FROM orders")
    .get() as { max_num: number | null };
  const next = Math.max(1048, Number(row.max_num ?? 1048)) + 1;
  return `#HL-${next}`;
}

export interface CreateOrderResult {
  order: OrderDto;
  availableBalance: number;
}

export function createOrder(
  db: Db,
  input: CreateOrderInput,
  now: Date,
  onBalanceChange: (deltaCents: number) => void
): OrderDto {
  const customer = getCustomerRow(db, input.customerId);
  if (!customer) throw ApiError.notFound('Customer', input.customerId);

  const priced = priceOrder(db, input.items, input.promoCode, input.shippingFee ?? 0, now);
  const ts = now.toISOString();
  const orderId = newId('ord');
  const orderNumber = nextOrderNumber(db);
  const status: OrderStatus = input.markPaid ? 'to_fulfill' : 'pending_payment';
  const shippingAddress =
    input.shippingAddress?.trim() || [customer.city, customer.country].filter(Boolean).join(', ');

  db.prepare(
    `INSERT INTO orders (id, order_number, customer_id, customer_name, customer_email,
       shipping_address, channel, payment_method, status, subtotal_cents, discount_cents,
       promo_code, shipping_fee_cents, tax_cents, total_cents, internal_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    orderId,
    orderNumber,
    customer.id,
    customer.name,
    customer.email,
    shippingAddress,
    input.channel,
    input.paymentMethod,
    status,
    toCents(priced.subtotal),
    toCents(priced.discount),
    priced.promoCode ?? null,
    toCents(priced.shippingFee),
    toCents(priced.tax),
    toCents(priced.total),
    input.note?.trim() ?? null,
    ts,
    ts
  );
  insertOrderItems(db, orderId, priced.lines);

  appendEvent(
    db,
    orderId,
    {
      timestamp: ts,
      title: `Manual order created (${input.channel})`,
      detail: priced.promoCode ? `Promo code ${priced.promoCode} applied` : undefined,
      type: 'status',
      actor: ACTOR,
    },
    now
  );
  if (input.markPaid) {
    appendEvent(
      db,
      orderId,
      {
        timestamp: ts,
        title: `Payment captured (${priced.total.toFixed(2)})`,
        detail: `Processed via ${input.paymentMethod}`,
        type: 'payment',
        actor: ACTOR,
      },
      now
    );
  }
  if (input.note?.trim()) {
    appendEvent(
      db,
      orderId,
      {
        timestamp: ts,
        title: 'Internal note added',
        detail: input.note.trim(),
        type: 'note',
        actor: ACTOR,
      },
      now
    );
  }

  // Inventory + promo redemption + customer rollup
  const quantities = new Map<string, number>();
  for (const line of priced.lines) {
    quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.quantity);
  }
  for (const [productId, quantity] of quantities) {
    db.prepare(
      'UPDATE products SET stock = MAX(0, stock - ?), sold_count = sold_count + ?, updated_at = ? WHERE id = ?'
    ).run(quantity, quantity, ts, productId);
  }
  if (priced.promotionId) incrementPromotionUsage(db, priced.promotionId, ts);

  db.prepare(
    `UPDATE customers SET last_order_at = ?, historical_orders = historical_orders + 1,
       historical_spend_cents = historical_spend_cents + ? WHERE id = ?`
  ).run(ts, toCents(priced.total), customer.id);

  if (input.markPaid) {
    const fee = Number((priced.total * 0.029 + 0.3).toFixed(2));
    db.prepare(
      `INSERT INTO ledger_entries (id, created_at, type, reference, description, gross_cents,
         fee_cents, net_cents, status, order_id)
       VALUES (?, ?, 'charge', ?, ?, ?, ?, ?, 'pending', ?)`
    ).run(
      newId('led'),
      ts,
      orderNumber,
      `${input.paymentMethod} capture — ${customer.name}`,
      toCents(priced.total),
      toCents(fee),
      toCents(priced.total - fee),
      orderId
    );
  }

  void onBalanceChange;
  return getOrder(db, orderId);
}

function assertStatus(order: OrderRow, allowed: OrderStatus[]): void {
  if (!allowed.includes(order.status)) {
    throw ApiError.invalidTransition(
      `Order ${order.order_number} is "${order.status}"; this action requires one of ${allowed.join(', ')}.`
    );
  }
}

export function markOrderPaid(
  db: Db,
  orderId: string,
  now: Date,
  onBalanceChange: (deltaCents: number) => void
): OrderDto {
  const row = getOrderRow(db, orderId);
  if (!row) throw ApiError.notFound('Order', orderId);
  assertStatus(row, ['pending_payment']);
  const ts = now.toISOString();
  db.prepare("UPDATE orders SET status = 'to_fulfill', updated_at = ? WHERE id = ?").run(ts, orderId);
  appendEvent(
    db,
    orderId,
    {
      timestamp: ts,
      title: `Payment confirmed (${fromCents(row.total_cents).toFixed(2)})`,
      detail: `Verified via ${row.payment_method}`,
      type: 'payment',
      actor: ACTOR,
    },
    now
  );

  const fee = Number((fromCents(row.total_cents) * 0.029 + 0.3).toFixed(2));
  db.prepare(
    `INSERT INTO ledger_entries (id, created_at, type, reference, description, gross_cents,
       fee_cents, net_cents, status, order_id)
     VALUES (?, ?, 'charge', ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(
    newId('led'),
    ts,
    row.order_number,
    `${row.payment_method} capture — ${row.customer_name}`,
    row.total_cents,
    toCents(fee),
    row.total_cents - toCents(fee),
    orderId
  );
  void onBalanceChange;
  return getOrder(db, orderId);
}

function generateTracking(carrier: string, seed: number): string {
  const prefix = carrier.replace(/[^A-Z]/gi, '').slice(0, 3).toUpperCase() || 'TRK';
  return `${prefix}${String(seed).slice(-7)}${Math.floor(Math.random() * 10)}`;
}

export function shipOrder(
  db: Db,
  orderId: string,
  carrier: string,
  trackingNumber: string | undefined,
  now: Date
): OrderDto {
  const row = getOrderRow(db, orderId);
  if (!row) throw ApiError.notFound('Order', orderId);
  assertStatus(row, ['to_fulfill']);
  const tracking = trackingNumber?.trim() || generateTracking(carrier, Date.now());
  const ts = now.toISOString();
  db.prepare(
    "UPDATE orders SET status = 'shipped', carrier = ?, tracking_number = ?, updated_at = ? WHERE id = ?"
  ).run(carrier.trim(), tracking, ts, orderId);
  appendEvent(
    db,
    orderId,
    {
      timestamp: ts,
      title: `Shipment dispatched via ${carrier}`,
      detail: `Tracking #${tracking}`,
      type: 'fulfillment',
      actor: ACTOR,
    },
    now
  );
  return getOrder(db, orderId);
}

export function bulkShipOrders(
  db: Db,
  orderIds: string[],
  carrier: string,
  now: Date
): { shipped: OrderDto[]; skipped: { id: string; reason: string }[] } {
  const shipped: OrderDto[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const id of orderIds) {
    const row = getOrderRow(db, id);
    if (!row) {
      skipped.push({ id, reason: 'not_found' });
      continue;
    }
    if (row.status !== 'to_fulfill') {
      skipped.push({ id, reason: `status:${row.status}` });
      continue;
    }
    shipped.push(shipOrder(db, id, carrier, undefined, now));
  }
  return { shipped, skipped };
}

export function deliverOrder(db: Db, orderId: string, now: Date): OrderDto {
  const row = getOrderRow(db, orderId);
  if (!row) throw ApiError.notFound('Order', orderId);
  assertStatus(row, ['shipped']);
  const ts = now.toISOString();

  db.prepare("UPDATE orders SET status = 'delivered', updated_at = ? WHERE id = ?").run(ts, orderId);
  appendEvent(
    db,
    orderId,
    {
      timestamp: ts,
      title: 'Order marked as delivered',
      detail: row.tracking_number ? `Carrier confirmed delivery (#${row.tracking_number})` : undefined,
      type: 'status',
      actor: ACTOR,
    },
    now
  );
  return getOrder(db, orderId);
}

/**
 * Settles every pending charge of the given order and returns the cents that
 * should be added to the merchant's available balance.
 */
export function settleOrderLedger(db: Db, orderNumber: string): number {
  const rows = db
    .prepare(
      "SELECT id, net_cents FROM ledger_entries WHERE reference = ? AND type = 'charge' AND status = 'pending'"
    )
    .all(orderNumber) as unknown as { id: string; net_cents: number }[];
  if (rows.length === 0) return 0;
  const total = rows.reduce((sum, row) => sum + Number(row.net_cents), 0);
  db.prepare(
    "UPDATE ledger_entries SET status = 'settled' WHERE reference = ? AND type = 'charge' AND status = 'pending'"
  ).run(orderNumber);
  return total;
}

export interface RefundInput {
  targetStatus: 'refunded' | 'cancelled';
  reason?: string;
  restock: boolean;
}

export function refundOrCancelOrder(
  db: Db,
  orderId: string,
  input: RefundInput,
  now: Date
): OrderDto {
  const row = getOrderRow(db, orderId);
  if (!row) throw ApiError.notFound('Order', orderId);
  if (row.status === 'refunded' || row.status === 'cancelled') {
    throw ApiError.invalidTransition(`Order ${row.order_number} is already ${row.status}.`);
  }
  const ts = now.toISOString();
  const wasPaid = !['pending_payment', 'cancelled', 'refunded'].includes(row.status);

  db.prepare(
    'UPDATE orders SET status = ?, refund_reason = ?, updated_at = ? WHERE id = ?'
  ).run(input.targetStatus, input.reason?.trim() || row.refund_reason, ts, orderId);

  if (input.restock) {
    const items = db
      .prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?')
      .all(orderId) as unknown as { product_id: string | null; quantity: number }[];
    for (const item of items) {
      if (!item.product_id) continue;
      db.prepare(
        `UPDATE products SET stock = stock + ?, sold_count = MAX(0, sold_count - ?), updated_at = ?
         WHERE id = ?`
      ).run(Number(item.quantity), Number(item.quantity), ts, item.product_id);
    }
  }

  if (wasPaid) {
    const totalCents = Number(row.total_cents);
    const refundedCents = Number(
      (
        db
          .prepare(
            "SELECT COALESCE(SUM(gross_cents), 0) AS gross FROM ledger_entries WHERE reference = ? AND type = 'refund'"
          )
          .get(row.order_number) as { gross: number }
      ).gross ?? 0
    );
    const remaining = Math.max(0, totalCents + refundedCents);
    if (remaining > 0) {
      db.prepare(
        `INSERT INTO ledger_entries (id, created_at, type, reference, description, gross_cents,
           fee_cents, net_cents, status, order_id)
         VALUES (?, ?, 'refund', ?, ?, ?, 0, ?, 'settled', ?)`
      ).run(
        newId('led'),
        ts,
        row.order_number,
        `${input.targetStatus === 'refunded' ? 'Refund issued' : 'Order cancelled'} — ${row.customer_name}`,
        -remaining,
        -remaining,
        orderId
      );
    }
  }

  const label = input.targetStatus === 'refunded' ? 'Full refund issued' : 'Order cancelled';
  const detailParts = [
    input.reason?.trim() || 'Processed by merchant',
    input.restock ? 'Inventory restocked' : 'Inventory not restocked',
  ];
  appendEvent(
    db,
    orderId,
    {
      timestamp: ts,
      title: label,
      detail: detailParts.join(' · '),
      type: 'refund',
      actor: ACTOR,
    },
    now
  );
  return getOrder(db, orderId);
}

export function addOrderNote(
  db: Db,
  orderId: string,
  note: string,
  actor: string | undefined,
  now: Date
): OrderDto {
  const row = getOrderRow(db, orderId);
  if (!row) throw ApiError.notFound('Order', orderId);
  const trimmed = note.trim();
  if (!trimmed) throw ApiError.validation('A note cannot be empty.');
  const ts = now.toISOString();
  db.prepare('UPDATE orders SET updated_at = ? WHERE id = ?').run(ts, orderId);
  appendEvent(
    db,
    orderId,
    {
      timestamp: ts,
      title: 'Internal note added',
      detail: trimmed,
      type: 'note',
      actor: actor ?? ACTOR,
    },
    now
  );
  return getOrder(db, orderId);
}

export function countActionableOrders(db: Db): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS count FROM orders WHERE status IN ('to_fulfill','refund_requested')"
    )
    .get() as { count: number };
  return Number(row.count);
}

export function readPromoForOrder(db: Db, orderId: string): string | null {
  const row = getOrderRow(db, orderId);
  if (!row?.promo_code) return null;
  return findPromotionRowByCode(db, row.promo_code)?.id ?? null;
}

export function parseOrderDetail(detail: string | null): string | undefined {
  return parseJson<string | null>(detail, null) ?? undefined;
}
