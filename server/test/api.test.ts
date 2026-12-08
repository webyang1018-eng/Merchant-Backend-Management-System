// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDatabase, type Db } from '../src/db/index.ts';
import { seedDatabase } from '../src/db/seed.ts';

const FIXED_NOW = new Date('2026-11-18T12:00:00Z');

describe('Merchant API', () => {
  let db: Db;
  let app: Express;

  beforeEach(() => {
    db = openDatabase(':memory:');
    seedDatabase(db, FIXED_NOW);
    app = createApp({ db, config: loadConfig({ databaseFile: ':memory:', apiKey: null }), now: () => FIXED_NOW });
  });

  afterEach(() => {
    db.close();
  });

  it('serves health, openapi and the seeded store summary', async () => {
    const health = await request(app).get('/health').expect(200);
    expect(health.body.status).toBe('ok');

    const spec = await request(app).get('/openapi.json').expect(200);
    expect(spec.body.openapi).toBe('3.1.0');
    expect(Object.keys(spec.body.paths).length).toBeGreaterThan(20);

    const store = await request(app).get('/api/v1/store').expect(200);
    expect(store.body.storeName).toBe('Harbor & Loom');
    expect(store.body.staffCount).toBe(5);
  });

  it('lists, filters and paginates products', async () => {
    const all = await request(app).get('/api/v1/products').expect(200);
    expect(all.body.total).toBe(12);

    const page = await request(app).get('/api/v1/products?page=2&pageSize=5').expect(200);
    expect(page.body.data).toHaveLength(5);
    expect(page.body.page).toBe(2);

    const leather = await request(app).get('/api/v1/products?category=Leather%20Goods').expect(200);
    expect(leather.body.data.every((p: { category: string }) => p.category === 'Leather Goods')).toBe(true);

    const search = await request(app).get('/api/v1/products?search=duffel').expect(200);
    expect(search.body.total).toBeGreaterThan(0);
  });

  it('creates, updates, adjusts and bulk-updates products', async () => {
    const create = await request(app)
      .post('/api/v1/products')
      .send({
        sku: 'test-sku-1',
        name: 'Test Tote',
        category: 'Accessories',
        status: 'active',
        price: 89.5,
        cost: 30,
        stock: 10,
        lowStockThreshold: 4,
        description: 'A test tote',
        swatchColor: '#123456',
      })
      .expect(201);
    expect(create.body.sku).toBe('TEST-SKU-1');
    expect(create.body.price).toBe(89.5);

    const duplicate = await request(app)
      .post('/api/v1/products')
      .send({ sku: 'TEST-SKU-1', name: 'Dupe', category: 'Accessories', price: 1, cost: 1 })
      .expect(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');

    const stock = await request(app)
      .patch(`/api/v1/products/${create.body.id}/stock`)
      .send({ newStock: 2 })
      .expect(200);
    expect(stock.body.stock).toBe(2);

    const bulk = await request(app)
      .patch('/api/v1/products/bulk/status')
      .send({ ids: [create.body.id], status: 'archived' })
      .expect(200);
    expect(bulk.body.updated).toBe(1);

    await request(app)
      .post('/api/v1/products/bulk/delete')
      .send({ ids: [create.body.id] })
      .expect(200);
    await request(app).get(`/api/v1/products/${create.body.id}`).expect(404);
  });

  it('prices a manual order server side, deducts stock and writes the ledger', async () => {
    const before = await request(app).get('/api/v1/products/prod-01').expect(200);
    const customer = await request(app).get('/api/v1/customers/cust-01').expect(200);

    const quote = await request(app)
      .post('/api/v1/promotions/quote')
      .send({
        items: [{ productId: 'prod-01', quantity: 2 }],
        promoCode: 'AUTUMN20',
        shippingFee: 12,
      })
      .expect(200);
    expect(quote.body.subtotal).toBe(596);
    expect(quote.body.discount).toBe(119.2);
    expect(quote.body.shippingFee).toBe(0); // above the free shipping threshold
    expect(quote.body.tax).toBeCloseTo(42.91, 2);
    expect(quote.body.total).toBeCloseTo(519.71, 2);

    const created = await request(app)
      .post('/api/v1/orders')
      .send({
        customerId: customer.body.id,
        items: [{ productId: 'prod-01', quantity: 2 }],
        channel: 'Online Store',
        paymentMethod: 'Visa •••• 4242',
        markPaid: true,
        promoCode: 'AUTUMN20',
        shippingFee: 12,
      })
      .expect(201);

    expect(created.body.status).toBe('to_fulfill');
    expect(created.body.total).toBeCloseTo(519.71, 2);
    expect(created.body.events.length).toBeGreaterThanOrEqual(2);
    expect(created.body.orderNumber).toBe('#HL-1049');

    const after = await request(app).get('/api/v1/products/prod-01').expect(200);
    expect(after.body.stock).toBe(before.body.stock - 2);

    const ledger = await request(app).get('/api/v1/finance/ledger?type=charge').expect(200);
    expect(ledger.body.data[0].reference).toBe(created.body.orderNumber);
  });

  it('rejects orders that exceed available stock', async () => {
    const response = await request(app)
      .post('/api/v1/orders')
      .send({
        customerId: 'cust-01',
        items: [{ productId: 'prod-01', quantity: 9999 }],
        channel: 'Online Store',
        paymentMethod: 'Visa •••• 4242',
      })
      .expect(409);
    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('enforces the order state machine and settles balance on delivery', async () => {
    const created = await request(app)
      .post('/api/v1/orders')
      .send({
        customerId: 'cust-01',
        items: [{ productId: 'prod-07', quantity: 1 }],
        channel: 'POS Retail',
        paymentMethod: 'Apple Pay',
        markPaid: true,
      })
      .expect(201);

    const earlyDelivery = await request(app)
      .post(`/api/v1/orders/${created.body.id}/deliver`)
      .expect(409);
    expect(earlyDelivery.body.error.code).toBe('INVALID_TRANSITION');

    const shipped = await request(app)
      .post(`/api/v1/orders/${created.body.id}/ship`)
      .send({ carrier: 'DHL Express' })
      .expect(200);
    expect(shipped.body.status).toBe('shipped');
    expect(shipped.body.trackingNumber).toMatch(/^DHL/);

    const balanceBefore = await request(app).get('/api/v1/finance/summary').expect(200);
    const delivered = await request(app)
      .post(`/api/v1/orders/${created.body.id}/deliver`)
      .expect(200);
    expect(delivered.body.order.status).toBe('delivered');
    expect(delivered.body.settled).toBeGreaterThan(0);

    const balanceAfter = await request(app).get('/api/v1/finance/summary').expect(200);
    expect(balanceAfter.body.availableBalance).toBeGreaterThan(balanceBefore.body.availableBalance);
  });

  it('bulk ships only eligible orders', async () => {
    const response = await request(app)
      .post('/api/v1/orders/bulk/ship')
      .send({ orderIds: ['ord-1048', 'ord-1010'], carrier: 'FedEx' })
      .expect(200);
    const shippedIds = response.body.shipped.map((o: { id: string }) => o.id);
    const skippedIds = response.body.skipped.map((o: { id: string }) => o.id);
    expect(shippedIds.length + skippedIds.length).toBe(2);
    expect(response.body.skipped.every((s: { reason: string }) => s.reason.startsWith('status:') || s.reason === 'not_found')).toBe(true);
  });

  it('refunds an order and restocks inventory exactly once', async () => {
    const product = await request(app).get('/api/v1/products/prod-07').expect(200);

    const created = await request(app)
      .post('/api/v1/orders')
      .send({
        customerId: 'cust-02',
        items: [{ productId: 'prod-07', quantity: 3 }],
        channel: 'Mobile App',
        paymentMethod: 'Apple Pay',
        markPaid: true,
      })
      .expect(201);

    const middle = await request(app).get('/api/v1/products/prod-07').expect(200);
    expect(middle.body.stock).toBe(product.body.stock - 3);

    await request(app)
      .post(`/api/v1/orders/${created.body.id}/refund`)
      .send({ targetStatus: 'refunded', reason: 'Customer changed their mind', restock: true })
      .expect(200);

    const restocked = await request(app).get('/api/v1/products/prod-07').expect(200);
    expect(restocked.body.stock).toBe(product.body.stock);

    const again = await request(app)
      .post(`/api/v1/orders/${created.body.id}/refund`)
      .send({ targetStatus: 'refunded', restock: true })
      .expect(409);
    expect(again.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('validates promo codes and reports the rejection reason', async () => {
    const ok = await request(app)
      .post('/api/v1/promotions/validate')
      .send({ code: 'autumn20', subtotal: 400 })
      .expect(200);
    expect(ok.body.valid).toBe(true);
    expect(ok.body.discount).toBe(80);

    const paused = await request(app)
      .post('/api/v1/promotions/validate')
      .send({ code: 'LINEN10', subtotal: 400 })
      .expect(422);
    expect(paused.body.error.details.kind).toBe('inactive');

    const unknown = await request(app)
      .post('/api/v1/promotions/validate')
      .send({ code: 'NOPE', subtotal: 400 })
      .expect(422);
    expect(unknown.body.error.details.kind).toBe('unknown');
  });

  it('derives coupon status from the validity window without mutating it', async () => {
    const before = await request(app).get('/api/v1/promotions').expect(200);
    const byCode = Object.fromEntries(
      before.body.data.map((p: { code: string; status: string }) => [p.code, p.status])
    );
    expect(byCode.AUTUMN20).toBe('active');
    expect(byCode.LINEN10).toBe('paused');
    // BFCM25 runs Nov 27 – Dec 1, so at FIXED_NOW (Nov 18) it is still upcoming.
    expect(byCode.BFCM25).toBe('scheduled');

    const stored = db.prepare("SELECT status FROM promotions WHERE code = 'BFCM25'").get() as {
      status: string;
    };
    expect(stored.status).toBe('scheduled');
  });

  it('creates, toggles and deletes a coupon', async () => {
    const created = await request(app)
      .post('/api/v1/promotions')
      .send({
        code: 'FALL10',
        title: 'Fall release',
        type: 'percentage',
        value: 10,
        minOrderAmount: 100,
        status: 'active',
        startsAt: '2026-11-01',
        endsAt: '2026-12-31',
      })
      .expect(201);
    expect(created.body.code).toBe('FALL10');

    const toggled = await request(app)
      .post(`/api/v1/promotions/${created.body.id}/toggle`)
      .expect(200);
    expect(toggled.body.status).toBe('paused');

    await request(app).delete(`/api/v1/promotions/${created.body.id}`).expect(204);
    await request(app).get('/api/v1/promotions').expect(200);
  });

  it('requests a payout and advances its settlement status', async () => {
    const before = await request(app).get('/api/v1/finance/summary').expect(200);

    const payout = await request(app)
      .post('/api/v1/finance/payouts')
      .send({ amount: 500, method: 'Instant Transfer' })
      .expect(201);
    expect(payout.body.fee).toBe(5);
    expect(payout.body.netAmount).toBe(495);
    expect(payout.body.status).toBe('processing');

    const after = await request(app).get('/api/v1/finance/summary').expect(200);
    expect(after.body.availableBalance).toBeCloseTo(before.body.availableBalance - 500, 2);

    const inTransit = await request(app)
      .patch(`/api/v1/finance/payouts/${payout.body.id}`)
      .send({ status: 'in_transit' })
      .expect(200);
    expect(inTransit.body.status).toBe('in_transit');

    const tooMuch = await request(app)
      .post('/api/v1/finance/payouts')
      .send({ amount: 999999, method: 'Standard ACH' })
      .expect(422);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_FUNDS');
  });

  it('exports the ledger as CSV and guards the docs', async () => {
    const csv = await request(app).get('/api/v1/finance/ledger.csv').expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\n')[0]).toContain('Date,Type,Reference');

    const docs = await request(app).get('/docs/').expect(200);
    expect(docs.text).toContain('SwaggerUIBundle');
  });

  it('updates store settings and validates input', async () => {
    const updated = await request(app)
      .patch('/api/v1/store/settings')
      .send({ currency: 'CNY', storefrontLive: false, notifications: { weeklyDigest: true } })
      .expect(200);
    expect(updated.body.currency).toBe('CNY');
    expect(updated.body.storefrontLive).toBe(false);
    expect(updated.body.notifications.weeklyDigest).toBe(true);
    expect(updated.body.notifications.newOrders).toBe(true);

    await request(app).patch('/api/v1/store/settings').send({ taxRate: 250 }).expect(422);
  });

  it('manages staff, shipping zones and alerts', async () => {
    const invited = await request(app)
      .post('/api/v1/store/staff')
      .send({ name: 'New Hire', email: 'hire@harborandloom.com', role: 'Support Agent' })
      .expect(201);
    expect(invited.body.status).toBe('invited');

    await request(app)
      .patch(`/api/v1/store/staff/${invited.body.id}`)
      .send({ role: 'Fulfillment Specialist' })
      .expect(200);
    await request(app).delete(`/api/v1/store/staff/${invited.body.id}`).expect(204);

    const owner = await request(app)
      .delete('/api/v1/store/staff/stf-01')
      .expect(422);
    expect(owner.body.error.code).toBe('VALIDATION_ERROR');

    const zone = await request(app)
      .post('/api/v1/store/shipping-zones')
      .send({
        name: 'Oceania',
        regions: 'NZ, AU',
        standardRate: 18,
        expressRate: 32,
        estimatedDays: '3-5 days',
        enabled: true,
      })
      .expect(201);
    expect(zone.body.standardRate).toBe(18);

    const alerts = await request(app).get('/api/v1/store/alerts').expect(200);
    expect(alerts.body.data.length).toBeGreaterThan(0);
    const read = await request(app)
      .post('/api/v1/store/alerts/read')
      .send({ ids: 'all' })
      .expect(200);
    expect(read.body.data.every((a: { read: boolean }) => a.read)).toBe(true);
  });

  it('builds the overview for every range and searches orders', async () => {
    for (const range of ['7d', '30d', '90d', '12m']) {
      const response = await request(app).get(`/api/v1/overview?range=${range}`).expect(200);
      expect(response.body.range).toBe(range);
      expect(response.body.kpis.grossRevenue).toBeGreaterThan(0);
      expect(response.body.channels).toHaveLength(4);
    }

    const search = await request(app).get('/api/v1/orders?search=clara').expect(200);
    expect(search.body.data[0].customerName).toBe('Clara Tan');

    const open = await request(app).get('/api/v1/orders?status=open').expect(200);
    expect(open.body.data.length).toBeGreaterThan(0);
    expect(open.body.actionable).toBeGreaterThanOrEqual(0);
  });

  it('requires an api key when one is configured', async () => {
    const guarded = createApp({
      db,
      config: loadConfig({ databaseFile: ':memory:', apiKey: 'secret-key' }),
      now: () => FIXED_NOW,
    });
    await request(guarded).get('/api/v1/products').expect(401);
    await request(guarded).get('/api/v1/products').set('x-api-key', 'secret-key').expect(200);
  });

  it('returns structured validation and not-found errors', async () => {
    const invalid = await request(app)
      .post('/api/v1/customers')
      .send({ name: '', email: 'not-an-email' })
      .expect(422);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(invalid.body.error.details)).toBe(true);

    await request(app).get('/api/v1/orders/does-not-exist').expect(404);
    await request(app).get('/api/v1/nope').expect(404);
  });
});
