import type { Db } from '../db/index.ts';
import { setMeta, truncateAll } from '../db/index.ts';
import { toCents } from '../money.ts';
import {
  SEED_CUSTOMERS,
  SEED_LEDGER,
  SEED_ORDERS,
  SEED_PAYOUTS,
  SEED_PRODUCTS,
  SEED_PROMOTIONS,
  SEED_SETTINGS,
  SEED_SHIPPING_ZONES,
  SEED_STAFF,
} from '../data/seedData.ts';

const SEED_AVAILABLE_BALANCE = 14820.5;

/**
 * Loads the demo store (the same dataset the React console ships with) into an
 * empty database. Safe to call repeatedly: it wipes business tables first.
 */
export function seedDatabase(db: Db, now: Date = new Date()): void {
  truncateAll(db);
  const createdAt = now.toISOString();

  const insertProduct = db.prepare(
    `INSERT INTO products (id, sku, name, category, status, price_cents, cost_cents, stock,
       low_stock_threshold, sold_count, description, swatch_color, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const product of SEED_PRODUCTS) {
    insertProduct.run(
      product.id,
      product.sku,
      product.name,
      product.category,
      product.status,
      toCents(product.price),
      toCents(product.cost),
      product.stock,
      product.lowStockThreshold,
      product.soldCount,
      product.description,
      product.swatchColor,
      product.updatedAt ?? createdAt,
      product.updatedAt ?? createdAt
    );
  }

  const insertCustomer = db.prepare(
    `INSERT INTO customers (id, name, email, phone, city, country, segment, tags, notes, joined_at,
       historical_orders, historical_spend_cents, last_order_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const customer of SEED_CUSTOMERS) {
    insertCustomer.run(
      customer.id,
      customer.name,
      customer.email,
      customer.phone,
      customer.city,
      customer.country,
      customer.segment,
      JSON.stringify(customer.tags ?? []),
      customer.notes ?? '',
      customer.joinedAt,
      customer.historicalOrders,
      toCents(customer.historicalSpend),
      customer.lastOrderAt || null
    );
  }

  const insertPromo = db.prepare(
    `INSERT INTO promotions (id, code, title, type, value_cents, percent_value, min_order_cents,
       usage_count, usage_limit, status, starts_at, ends_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const promo of SEED_PROMOTIONS) {
    insertPromo.run(
      promo.id,
      promo.code,
      promo.title,
      promo.type,
      promo.type === 'fixed' ? toCents(promo.value) : 0,
      promo.type === 'percentage' ? promo.value : 0,
      toCents(promo.minOrderAmount),
      promo.usageCount,
      promo.usageLimit,
      promo.status,
      promo.startsAt,
      promo.endsAt
    );
  }

  const insertOrder = db.prepare(
    `INSERT INTO orders (id, order_number, customer_id, customer_name, customer_email,
       shipping_address, channel, payment_method, status, subtotal_cents, discount_cents,
       promo_code, shipping_fee_cents, tax_cents, total_cents, carrier, tracking_number,
       refund_reason, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertItem = db.prepare(
    `INSERT INTO order_items (id, order_id, product_id, sku, name, unit_price_cents, quantity,
       swatch_color, position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertEvent = db.prepare(
    `INSERT INTO order_events (id, order_id, timestamp, title, detail, type, actor, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const order of SEED_ORDERS) {
    insertOrder.run(
      order.id,
      order.orderNumber,
      order.customerId,
      order.customerName,
      order.customerEmail,
      order.shippingAddress,
      order.channel,
      order.paymentMethod,
      order.status,
      toCents(order.subtotal),
      toCents(order.discount),
      order.promoCode ?? null,
      toCents(order.shippingFee),
      toCents(order.tax),
      toCents(order.total),
      order.carrier ?? null,
      order.trackingNumber ?? null,
      order.refundReason ?? null,
      order.createdAt,
      order.updatedAt
    );
    order.items.forEach((item, index) => {
      insertItem.run(
        `${order.id}-item-${index + 1}`,
        order.id,
        item.productId,
        item.sku,
        item.name,
        toCents(item.unitPrice),
        item.quantity,
        item.swatchColor,
        index
      );
    });
    for (const event of order.events ?? []) {
      insertEvent.run(
        event.id,
        order.id,
        event.timestamp,
        event.title,
        event.detail ?? null,
        event.type,
        event.actor ?? null,
        order.createdAt
      );
    }
  }

  const insertPayout = db.prepare(
    `INSERT INTO payouts (id, reference, initiated_at, arrival_date, destination, method,
       gross_cents, fee_cents, net_cents, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const payout of SEED_PAYOUTS) {
    insertPayout.run(
      payout.id,
      payout.reference,
      payout.initiatedAt,
      payout.arrivalDate,
      payout.destination,
      payout.method,
      toCents(payout.grossAmount),
      toCents(payout.fee),
      toCents(payout.netAmount),
      payout.status,
      payout.initiatedAt
    );
  }

  const insertLedger = db.prepare(
    `INSERT INTO ledger_entries (id, created_at, type, reference, description, gross_cents,
       fee_cents, net_cents, status, order_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  );
  for (const entry of SEED_LEDGER) {
    insertLedger.run(
      entry.id,
      entry.createdAt,
      entry.type,
      entry.reference,
      entry.description,
      toCents(entry.gross),
      toCents(entry.fee),
      toCents(entry.net),
      entry.status
    );
  }

  const insertStaff = db.prepare(
    `INSERT INTO staff (id, name, email, role, status, last_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const member of SEED_STAFF) {
    insertStaff.run(
      member.id,
      member.name,
      member.email,
      member.role,
      member.status,
      member.lastActive,
      createdAt
    );
  }

  const insertZone = db.prepare(
    `INSERT INTO shipping_zones (id, name, regions, standard_rate_cents, express_rate_cents,
       estimated_days, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const zone of SEED_SHIPPING_ZONES) {
    insertZone.run(
      zone.id,
      zone.name,
      zone.regions,
      toCents(zone.standardRate),
      toCents(zone.expressRate),
      zone.estimatedDays,
      zone.enabled ? 1 : 0
    );
  }

  db.prepare(
    `INSERT INTO store_settings (id, store_name, legal_name, store_handle, support_email,
       support_phone, business_address, currency, timezone, storefront_live, tax_rate,
       free_shipping_threshold_cents, settlement_bank, auto_payout_schedule, notifications, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    SEED_SETTINGS.storeName,
    SEED_SETTINGS.legalName,
    SEED_SETTINGS.storeHandle,
    SEED_SETTINGS.supportEmail,
    SEED_SETTINGS.supportPhone,
    SEED_SETTINGS.businessAddress,
    SEED_SETTINGS.currency,
    SEED_SETTINGS.timezone,
    SEED_SETTINGS.storefrontLive ? 1 : 0,
    SEED_SETTINGS.taxRate,
    toCents(SEED_SETTINGS.freeShippingThreshold),
    SEED_SETTINGS.settlementBank,
    SEED_SETTINGS.autoPayoutSchedule,
    JSON.stringify(SEED_SETTINGS.notifications),
    createdAt
  );

  setMeta(db, 'available_balance_cents', String(toCents(SEED_AVAILABLE_BALANCE)));
  setMeta(db, 'seeded_at', createdAt);
}
