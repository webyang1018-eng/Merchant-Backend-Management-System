import type { Db } from '../db/index.ts';
import { fromCents } from '../money.ts';
import { SALES_CHANNELS, type SalesChannel } from './orders.ts';
import { getFinanceSummary } from './finance.ts';
import { getSettings } from './settings.ts';

export type DateRangeKey = '7d' | '30d' | '90d' | '12m';

export interface OverviewKpis {
  grossRevenue: number;
  paidOrders: number;
  aov: number;
  completedOrders: number;
  awaitingDispatch: number;
  refundRequests: number;
  lowStockSkus: number;
  outOfStockSkus: number;
  availablePayout: number;
  readyToSettle: number;
  freeShippingThreshold: number;
}

export interface SeriesPoint {
  date: string;
  revenue: number;
  orders: number;
  refunds: number;
}

export interface ChannelBreakdown {
  channel: SalesChannel;
  orders: number;
  revenue: number;
}

export interface TopProduct {
  productId: string;
  name: string;
  sku: string;
  unitsSold: number;
  revenue: number;
  swatchColor: string;
}

export interface OverviewResponse {
  range: DateRangeKey;
  from: string;
  to: string;
  currency: string;
  kpis: OverviewKpis;
  series: SeriesPoint[];
  channels: ChannelBreakdown[];
  topProducts: TopProduct[];
  recentOrders: { id: string; orderNumber: string; customerName: string; total: number; status: string; createdAt: string; channel: string }[];
}

export function rangeWindow(range: DateRangeKey, now: Date): { from: Date; to: Date; bucket: 'day' | 'week' | 'month' } {
  const to = new Date(now);
  const from = new Date(now);
  if (range === '7d') {
    from.setUTCDate(from.getUTCDate() - 6);
    return { from, to, bucket: 'day' };
  }
  if (range === '30d') {
    from.setUTCDate(from.getUTCDate() - 29);
    return { from, to, bucket: 'day' };
  }
  if (range === '90d') {
    from.setUTCDate(from.getUTCDate() - 89);
    return { from, to, bucket: 'week' };
  }
  from.setUTCMonth(from.getUTCMonth() - 11);
  from.setUTCDate(1);
  return { from, to, bucket: 'month' };
}

const PAID_STATUSES = "('to_fulfill','shipped','delivered','refund_requested')";

export function buildOverview(db: Db, range: DateRangeKey, now: Date): OverviewResponse {
  const { from, to, bucket } = rangeWindow(range, now);
  const fromIso = from.toISOString();
  const bucketExpr =
    bucket === 'day'
      ? "substr(created_at, 1, 10)"
      : bucket === 'week'
        ? "strftime('%Y-%W', created_at)"
        : "substr(created_at, 1, 7)";

  const seriesRows = db
    .prepare(
      `SELECT ${bucketExpr} AS bucket,
              COALESCE(SUM(total_cents), 0) AS revenue_cents,
              COUNT(*) AS orders
         FROM orders
        WHERE created_at >= ? AND status IN ${PAID_STATUSES}
        GROUP BY bucket
        ORDER BY bucket ASC`
    )
    .all(fromIso) as unknown as { bucket: string; revenue_cents: number; orders: number }[];

  const refundRows = db
    .prepare(
      `SELECT ${bucketExpr} AS bucket, COALESCE(SUM(-gross_cents), 0) AS refund_cents
         FROM ledger_entries
        WHERE created_at >= ? AND type = 'refund'
        GROUP BY bucket`
    )
    .all(fromIso) as unknown as { bucket: string; refund_cents: number }[];
  const refundsByBucket = new Map(refundRows.map((r) => [r.bucket, Number(r.refund_cents)]));

  const series: SeriesPoint[] = seriesRows.map((row) => ({
    date: row.bucket,
    revenue: fromCents(Number(row.revenue_cents)),
    orders: Number(row.orders),
    refunds: fromCents(refundsByBucket.get(row.bucket) ?? 0),
  }));

  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(total_cents), 0) AS revenue_cents,
              COUNT(*) AS orders,
              SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS completed
         FROM orders
        WHERE created_at >= ? AND status IN ${PAID_STATUSES}`
    )
    .get(fromIso) as { revenue_cents: number; orders: number; completed: number };

  const pipeline = db
    .prepare(
      `SELECT SUM(CASE WHEN status = 'to_fulfill' THEN 1 ELSE 0 END) AS awaiting,
              SUM(CASE WHEN status = 'refund_requested' THEN 1 ELSE 0 END) AS refunds
         FROM orders`
    )
    .get() as { awaiting: number | null; refunds: number | null };

  const stock = db
    .prepare(
      `SELECT SUM(CASE WHEN status = 'active' AND stock <= low_stock_threshold AND stock > 0 THEN 1 ELSE 0 END) AS low,
              SUM(CASE WHEN stock <= 0 THEN 1 ELSE 0 END) AS oos
         FROM products`
    )
    .get() as { low: number | null; oos: number | null };

  const channelRows = db
    .prepare(
      `SELECT channel, COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS revenue_cents
         FROM orders
        WHERE created_at >= ? AND status IN ${PAID_STATUSES}
        GROUP BY channel`
    )
    .all(fromIso) as unknown as { channel: SalesChannel; orders: number; revenue_cents: number }[];

  const channels: ChannelBreakdown[] = SALES_CHANNELS.map((channel) => {
    const match = channelRows.find((row) => row.channel === channel);
    return {
      channel,
      orders: Number(match?.orders ?? 0),
      revenue: fromCents(Number(match?.revenue_cents ?? 0)),
    };
  });

  const topRows = db
    .prepare(
      `SELECT id, name, sku, sold_count, price_cents, swatch_color
         FROM products
        WHERE sold_count > 0
        ORDER BY sold_count DESC
        LIMIT 5`
    )
    .all() as unknown as {
    id: string;
    name: string;
    sku: string;
    sold_count: number;
    price_cents: number;
    swatch_color: string;
  }[];

  const finance = getFinanceSummary(db);
  const settings = getSettings(db);

  const recentOrders = db
    .prepare(
      `SELECT id, order_number, customer_name, total_cents, status, created_at, channel
         FROM orders ORDER BY created_at DESC LIMIT 5`
    )
    .all() as unknown as {
    id: string;
    order_number: string;
    customer_name: string;
    total_cents: number;
    status: string;
    created_at: string;
    channel: string;
  }[];

  const paidOrders = Number(totals.orders);
  const grossRevenue = fromCents(Number(totals.revenue_cents));

  return {
    range,
    from: fromIso,
    to: to.toISOString(),
    currency: settings.currency,
    kpis: {
      grossRevenue,
      paidOrders,
      aov: paidOrders > 0 ? Number((grossRevenue / paidOrders).toFixed(2)) : 0,
      completedOrders: Number(totals.completed ?? 0),
      awaitingDispatch: Number(pipeline.awaiting ?? 0),
      refundRequests: Number(pipeline.refunds ?? 0),
      lowStockSkus: Number(stock.low ?? 0),
      outOfStockSkus: Number(stock.oos ?? 0),
      availablePayout: finance.availableBalance,
      readyToSettle: finance.pendingSettlement,
      freeShippingThreshold: settings.freeShippingThreshold,
    },
    series,
    channels,
    topProducts: topRows.map((row) => ({
      productId: row.id,
      name: row.name,
      sku: row.sku,
      unitsSold: Number(row.sold_count),
      revenue: fromCents(Number(row.sold_count) * Number(row.price_cents)),
      swatchColor: row.swatch_color,
    })),
    recentOrders: recentOrders.map((row) => ({
      id: row.id,
      orderNumber: row.order_number,
      customerName: row.customer_name,
      total: fromCents(row.total_cents),
      status: row.status,
      createdAt: row.created_at,
      channel: row.channel,
    })),
  };
}
