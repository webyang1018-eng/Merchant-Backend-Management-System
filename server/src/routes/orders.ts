import { Router } from 'express';
import type { Ctx } from './types.ts';
import { parseWith } from '../middleware/common.ts';
import { transaction } from '../db/index.ts';
import {
  addOrderNote,
  bulkShipOrders,
  countActionableOrders,
  createOrder,
  deliverOrder,
  getOrder,
  listOrders,
  markOrderPaid,
  refundOrCancelOrder,
  settleOrderLedger,
  shipOrder,
} from '../services/orders.ts';
import { adjustBalanceCents } from '../services/finance.ts';
import {
  bulkShipSchema,
  createOrderSchema,
  idParamSchema,
  orderNoteSchema,
  orderQuerySchema,
  refundOrderSchema,
  shipOrderSchema,
} from '../validation/schemas.ts';

export function createOrdersRouter({ db, now }: Ctx): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const query = parseWith(orderQuerySchema, req.query);
    const result = listOrders(db, {
      ...query,
      status: query.status as never,
      sort: query.sort as never,
    });
    res.json({ ...result, actionable: countActionableOrders(db) });
  });

  /** Declared before `/:id` routes so `/bulk/ship` is not read as an order id. */
  router.post('/bulk/ship', (req, res) => {
    const { orderIds, carrier } = parseWith(bulkShipSchema, req.body);
    const result = transaction(db, () => bulkShipOrders(db, orderIds, carrier, now()));
    res.json({ shipped: result.shipped, skipped: result.skipped });
  });

  router.get('/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(getOrder(db, id));
  });

  /**
   * Prices and records a manual order in one transaction: inventory is
   * deducted, the promo redemption counted and the ledger entry written.
   */
  router.post('/', (req, res) => {
    const body = parseWith(createOrderSchema, req.body);
    const order = transaction(db, () => createOrder(db, body, now(), () => undefined));
    res.status(201).json(order);
  });

  router.post('/:id/capture', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const order = transaction(db, () => markOrderPaid(db, id, now(), () => undefined));
    res.json(order);
  });

  router.post('/:id/ship', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const { carrier, trackingNumber } = parseWith(shipOrderSchema, req.body);
    res.json(shipOrder(db, id, carrier, trackingNumber, now()));
  });

  /** Marking an order delivered settles its pending charge into the balance. */
  router.post('/:id/deliver', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const result = transaction(db, () => {
      const order = deliverOrder(db, id, now());
      const settledCents = settleOrderLedger(db, order.orderNumber);
      if (settledCents > 0) adjustBalanceCents(db, settledCents);
      return { order, settled: settledCents / 100 };
    });
    res.json(result);
  });

  router.post('/:id/refund', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const body = parseWith(refundOrderSchema, req.body);
    const order = transaction(db, () => {
      const updated = refundOrCancelOrder(db, id, body, now());
      // A refunded charge that was already settled must leave the balance.
      const pendingCharge = db
        .prepare(
          "SELECT COALESCE(SUM(gross_cents), 0) AS gross FROM ledger_entries WHERE order_id = ? AND type = 'charge' AND status = 'pending'"
        )
        .get(id) as { gross: number };
      if (Number(pendingCharge.gross) === 0) {
        adjustBalanceCents(db, -Math.round(updated.total * 100));
      }
      return updated;
    });
    res.json(order);
  });

  router.post('/:id/notes', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const { note, actor } = parseWith(orderNoteSchema, req.body);
    res.status(201).json(addOrderNote(db, id, note, actor, now()));
  });

  return router;
}
