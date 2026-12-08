import { Router } from 'express';
import type { Ctx } from './types.ts';
import { parseWith } from '../middleware/common.ts';
import {
  createCustomer,
  getCustomer,
  listCustomerOrders,
  listCustomers,
  updateCustomer,
} from '../services/customers.ts';
import { getOrder } from '../services/orders.ts';
import { customerInputSchema, customerQuerySchema, idParamSchema } from '../validation/schemas.ts';

export function createCustomersRouter({ db, now }: Ctx): Router {
  const router = Router();

  router.get('/', (req, res) => {
    res.json(listCustomers(db, parseWith(customerQuerySchema, req.query)));
  });

  router.get('/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(getCustomer(db, id));
  });

  /** Full order history for the customer detail drawer. */
  router.get('/:id/orders', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const orders = listCustomerOrders(db, id).map((row) => getOrder(db, row.id));
    res.json({ data: orders });
  });

  router.post('/', (req, res) => {
    const body = parseWith(customerInputSchema, req.body);
    res.status(201).json(createCustomer(db, body, now()));
  });

  router.put('/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const body = parseWith(customerInputSchema, req.body);
    res.json(updateCustomer(db, id, body, now()));
  });

  return router;
}
