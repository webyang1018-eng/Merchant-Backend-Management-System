import { Router } from 'express';
import type { Ctx } from './types.ts';
import { parseWith } from '../middleware/common.ts';
import {
  createProduct,
  adjustStock,
  bulkProductStatus,
  deleteProducts,
  getProduct,
  listProducts,
  updateProduct,
} from '../services/products.ts';
import {
  bulkIdsSchema,
  bulkStatusSchema,
  idParamSchema,
  productInputSchema,
  productQuerySchema,
  stockAdjustSchema,
} from '../validation/schemas.ts';

export function createProductsRouter({ db, now }: Ctx): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const query = parseWith(productQuerySchema, req.query);
    res.json(listProducts(db, query));
  });

  router.get('/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(getProduct(db, id));
  });

  router.post('/', (req, res) => {
    const body = parseWith(productInputSchema, req.body);
    res.status(201).json(createProduct(db, body, now()));
  });

  router.put('/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const body = parseWith(productInputSchema, req.body);
    res.json(updateProduct(db, id, body, now()));
  });

  /** Quick inventory adjustment from the catalogue table. */
  router.patch('/:id/stock', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const { newStock } = parseWith(stockAdjustSchema, req.body);
    res.json(adjustStock(db, id, newStock, now()));
  });

  router.patch('/bulk/status', (req, res) => {
    const { ids, status } = parseWith(bulkStatusSchema, req.body);
    res.json(bulkProductStatus(db, ids, status, now()));
  });

  router.post('/bulk/delete', (req, res) => {
    const { ids } = parseWith(bulkIdsSchema, req.body);
    res.json(deleteProducts(db, ids));
  });

  return router;
}
