import { Router } from 'express';
import type { Ctx } from './types.ts';
import { parseWith } from '../middleware/common.ts';
import { transaction } from '../db/index.ts';
import {
  advancePayout,
  getFinanceSummary,
  ledgerToCsv,
  listLedger,
  listPayouts,
  requestPayout,
} from '../services/finance.ts';
import {
  idParamSchema,
  ledgerQuerySchema,
  payoutSchema,
  payoutStatusSchema,
} from '../validation/schemas.ts';

export function createFinanceRouter({ db, now }: Ctx): Router {
  const router = Router();

  router.get('/summary', (_req, res) => {
    res.json(getFinanceSummary(db));
  });

  router.get('/payouts', (_req, res) => {
    res.json({ data: listPayouts(db) });
  });

  router.post('/payouts', (req, res) => {
    const { amount, method } = parseWith(payoutSchema, req.body);
    const payout = transaction(db, () => requestPayout(db, amount, method, now()));
    res.status(201).json(payout);
  });

  /** Demo-only settlement cycle so "in transit" payouts can be completed. */
  router.patch('/payouts/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const { status } = parseWith(payoutStatusSchema, req.body);
    res.json(advancePayout(db, id, status, now()));
  });

  router.get('/ledger', (req, res) => {
    const { type, limit } = parseWith(ledgerQuerySchema, req.query);
    res.json({ data: listLedger(db, type, limit) });
  });

  /** Streams a UTF-8 CSV statement (Excel friendly BOM) for the ledger tab. */
  router.get('/ledger.csv', (req, res) => {
    const { type, limit } = parseWith(ledgerQuerySchema, req.query);
    const csv = ledgerToCsv(listLedger(db, type, limit));
    res.type('text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ledger-statement.csv"');
    res.send(`\uFEFF${csv}`);
  });

  return router;
}
