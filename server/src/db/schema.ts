/**
 * Physical schema for the merchant console database.
 *
 * Conventions
 * - `id` columns are opaque strings (`prod-01`, `ord-1048`, ...) so the React
 *   console seed data can be imported without rewriting references.
 * - every monetary column uses the `_cents` suffix and stores integer cents.
 * - JSON-ish / list shaped fields (order items, events, tags) are stored as
 *   TEXT holding valid JSON, extracted with SQLite's json1 functions.
 * - enum columns use CHECK constraints so the database rejects bad statuses.
 */
export const SCHEMA_VERSION = 1;

export const SCHEMA_SQL = /* sql */ `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id                  TEXT PRIMARY KEY,
  sku                 TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL,
  category            TEXT NOT NULL CHECK (category IN
                        ('Apparel','Leather Goods','Home & Living','Accessories','Wellness')),
  status              TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('active','draft','archived')),
  price_cents         INTEGER NOT NULL CHECK (price_cents >= 0),
  cost_cents          INTEGER NOT NULL CHECK (cost_cents >= 0),
  stock               INTEGER NOT NULL DEFAULT 0,
  low_stock_threshold INTEGER NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  sold_count          INTEGER NOT NULL DEFAULT 0,
  description         TEXT NOT NULL DEFAULT '',
  swatch_color        TEXT NOT NULL DEFAULT '#0F766E',
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_status   ON products(status);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

CREATE TABLE IF NOT EXISTS customers (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  email             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone             TEXT NOT NULL DEFAULT '',
  city              TEXT NOT NULL DEFAULT '',
  country           TEXT NOT NULL DEFAULT '',
  segment           TEXT NOT NULL DEFAULT 'New' CHECK (segment IN ('VIP','Returning','New','At Risk')),
  tags              TEXT NOT NULL DEFAULT '[]',
  notes             TEXT NOT NULL DEFAULT '',
  joined_at         TEXT NOT NULL,
  historical_orders INTEGER NOT NULL DEFAULT 0,
  historical_spend_cents INTEGER NOT NULL DEFAULT 0,
  last_order_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_customers_segment ON customers(segment);

CREATE TABLE IF NOT EXISTS promotions (
  id                TEXT PRIMARY KEY,
  code              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  title             TEXT NOT NULL,
  type              TEXT NOT NULL CHECK (type IN ('percentage','fixed','free_shipping')),
  value_cents       INTEGER NOT NULL DEFAULT 0,
  percent_value     REAL NOT NULL DEFAULT 0 CHECK (percent_value >= 0 AND percent_value <= 100),
  min_order_cents   INTEGER NOT NULL DEFAULT 0 CHECK (min_order_cents >= 0),
  usage_count       INTEGER NOT NULL DEFAULT 0,
  usage_limit       INTEGER,
  status            TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('active','scheduled','paused','expired')),
  starts_at         TEXT NOT NULL,
  ends_at           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_promotions_status ON promotions(status);

CREATE TABLE IF NOT EXISTS orders (
  id               TEXT PRIMARY KEY,
  order_number     TEXT NOT NULL UNIQUE,
  customer_id      TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer_name    TEXT NOT NULL,
  customer_email   TEXT NOT NULL,
  shipping_address TEXT NOT NULL,
  channel          TEXT NOT NULL CHECK (channel IN
                     ('Online Store','POS Retail','Mobile App','Wholesale B2B')),
  payment_method   TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN
                     ('pending_payment','to_fulfill','shipped','delivered','refund_requested','refunded','cancelled')),
  subtotal_cents   INTEGER NOT NULL DEFAULT 0,
  discount_cents   INTEGER NOT NULL DEFAULT 0,
  promo_code       TEXT,
  shipping_fee_cents INTEGER NOT NULL DEFAULT 0,
  tax_cents        INTEGER NOT NULL DEFAULT 0,
  total_cents      INTEGER NOT NULL DEFAULT 0,
  carrier          TEXT,
  tracking_number  TEXT,
  refund_reason    TEXT,
  internal_note    TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_status   ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_created  ON orders(created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id          TEXT PRIMARY KEY,
  order_id    TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id  TEXT,
  sku         TEXT NOT NULL,
  name        TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  swatch_color TEXT NOT NULL DEFAULT '#0F766E',
  position    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS order_events (
  id         TEXT PRIMARY KEY,
  order_id   TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  timestamp  TEXT NOT NULL,
  title      TEXT NOT NULL,
  detail     TEXT,
  type       TEXT NOT NULL CHECK (type IN ('status','fulfillment','payment','note','refund')),
  actor      TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id, timestamp);

CREATE TABLE IF NOT EXISTS payouts (
  id              TEXT PRIMARY KEY,
  reference       TEXT NOT NULL UNIQUE,
  initiated_at    TEXT NOT NULL,
  arrival_date    TEXT NOT NULL,
  destination     TEXT NOT NULL,
  method          TEXT NOT NULL CHECK (method IN ('Standard ACH','Instant Transfer')),
  gross_cents     INTEGER NOT NULL,
  fee_cents       INTEGER NOT NULL DEFAULT 0,
  net_cents       INTEGER NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('paid','in_transit','processing')),
  created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN ('charge','refund','payout')),
  reference   TEXT NOT NULL,
  description TEXT NOT NULL,
  gross_cents INTEGER NOT NULL,
  fee_cents   INTEGER NOT NULL DEFAULT 0,
  net_cents   INTEGER NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('settled','pending')),
  order_id    TEXT REFERENCES orders(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_type ON ledger_entries(type);
CREATE INDEX IF NOT EXISTS idx_ledger_created ON ledger_entries(created_at DESC);

CREATE TABLE IF NOT EXISTS staff (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role        TEXT NOT NULL CHECK (role IN
                ('Owner','Store Manager','Fulfillment Specialist','Finance Analyst','Support Agent')),
  status      TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('active','invited')),
  last_active TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shipping_zones (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  regions             TEXT NOT NULL,
  standard_rate_cents INTEGER NOT NULL DEFAULT 0,
  express_rate_cents  INTEGER NOT NULL DEFAULT 0,
  estimated_days      TEXT NOT NULL,
  enabled             INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS store_settings (
  id                      INTEGER PRIMARY KEY CHECK (id = 1),
  store_name              TEXT NOT NULL,
  legal_name              TEXT NOT NULL,
  store_handle            TEXT NOT NULL,
  support_email           TEXT NOT NULL,
  support_phone           TEXT NOT NULL,
  business_address        TEXT NOT NULL,
  currency                TEXT NOT NULL CHECK (currency IN ('USD','CNY','SGD','EUR','GBP')),
  timezone                TEXT NOT NULL,
  storefront_live         INTEGER NOT NULL DEFAULT 1,
  tax_rate               REAL NOT NULL DEFAULT 0,
  free_shipping_threshold_cents INTEGER NOT NULL DEFAULT 0,
  settlement_bank         TEXT NOT NULL,
  auto_payout_schedule    TEXT NOT NULL CHECK (auto_payout_schedule IN ('daily','weekly','manual')),
  notifications           TEXT NOT NULL DEFAULT '{}',
  updated_at              TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id         TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  kind       TEXT NOT NULL,
  tone       TEXT NOT NULL CHECK (tone IN ('info','warning','critical')),
  title      TEXT NOT NULL,
  detail     TEXT NOT NULL,
  href       TEXT,
  read_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_alerts_created ON alerts(created_at DESC);
`;
