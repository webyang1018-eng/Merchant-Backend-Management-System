import { Router } from 'express';
import type { Ctx } from './types.ts';
import { parseWith } from '../middleware/common.ts';
import { transaction } from '../db/index.ts';
import {
  createPromotion,
  deletePromotion,
  evaluatePromotion,
  getPromotion,
  listPromotions,
  togglePromotion,
  updatePromotion,
} from '../services/promotions.ts';
import { getCustomerRow } from '../services/customers.ts';
import { priceOrder } from '../services/orders.ts';
import {
  idParamSchema,
  promotionInputSchema,
  customerSegmentSchema,
} from '../validation/schemas.ts';
import { z } from 'zod';

const validatePromoSchema = z.object({
  code: z.string().trim().min(1),
  subtotal: z.coerce.number().min(0),
  shippingFee: z.coerce.number().min(0).default(0),
  customerId: z.string().optional(),
});

const quoteSchema = z.object({
  customerId: z.string().optional(),
  items: z.array(z.object({ productId: z.string(), quantity: z.coerce.number().int().min(1) })).min(1),
  promoCode: z.string().trim().optional().nullable(),
  shippingFee: z.coerce.number().min(0).default(0),
});

export function createPromotionsRouter({ db, now }: Ctx): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ data: listPromotions(db, now()) });
  });

  /** Live promo validation used by the "create order" modal. */
  router.post('/validate', (req, res) => {
    const body = parseWith(validatePromoSchema, req.body);
    if (body.customerId) {
      const customer = getCustomerRow(db, body.customerId);
      if (!customer) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: `Customer "${body.customerId}" was not found.` },
        });
        return;
      }
      void customerSegmentSchema;
    }
    const evaluation = evaluatePromotion(db, body.code, body.subtotal, body.shippingFee, now());
    res.json({
      valid: Boolean(evaluation),
      code: evaluation?.promotion.code ?? body.code.toUpperCase(),
      discount: evaluation?.discount ?? 0,
      adjustedShipping: evaluation?.adjustedShipping ?? body.shippingFee,
      freeShipping: evaluation?.freeShipping ?? false,
    });
  });

  /** Server-side order quote so the UI total always matches what will be charged. */
  router.post('/quote', (req, res) => {
    const body = parseWith(quoteSchema, req.body);
    const priced = priceOrder(db, body.items, body.promoCode, body.shippingFee, now());
    res.json({
      subtotal: priced.subtotal,
      discount: priced.discount,
      shippingFee: priced.shippingFee,
      tax: priced.tax,
      total: priced.total,
      promoCode: priced.promoCode ?? null,
      lines: priced.lines,
    });
  });

  router.get('/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(getPromotion(db, id, now()));
  });

  router.post('/', (req, res) => {
    const body = parseWith(promotionInputSchema, req.body);
    res.status(201).json(
      createPromotion(db, {
        ...body,
        usageLimit: body.usageLimit ?? null,
      })
    );
  });

  router.put('/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const body = parseWith(promotionInputSchema, req.body);
    res.json(updatePromotion(db, id, { ...body, usageLimit: body.usageLimit ?? null }));
  });

  router.post('/:id/toggle', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    res.json(togglePromotion(db, id));
  });

  router.delete('/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    transaction(db, () => deletePromotion(db, id));
    res.status(204).end();
  });

  return router;
}
