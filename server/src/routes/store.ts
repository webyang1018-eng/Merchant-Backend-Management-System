import { Router } from 'express';
import { z } from 'zod';
import type { Ctx } from './types.ts';
import { parseWith } from '../middleware/common.ts';
import {
  createShippingZone,
  inviteStaff,
  listAlerts,
  listShippingZones,
  listStaff,
  markAlertsRead,
  removeStaff,
  storeSummary,
  syncAlerts,
  updateShippingZone,
  updateStaffRole,
} from '../services/store.ts';
import { getSettings, updateSettings } from '../services/settings.ts';
import {
  alertsReadSchema,
  idParamSchema,
  inviteStaffSchema,
  settingsPatchSchema,
  shippingZoneSchema,
  staffRoleUpdateSchema,
} from '../validation/schemas.ts';

export function createStoreRouter({ db, now }: Ctx): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(storeSummary(db));
  });

  router.get('/settings', (_req, res) => {
    res.json(getSettings(db));
  });

  router.patch('/settings', (req, res) => {
    const patch = parseWith(settingsPatchSchema, req.body);
    res.json(updateSettings(db, patch, now()));
  });

  router.get('/staff', (_req, res) => {
    res.json({ data: listStaff(db) });
  });

  router.post('/staff', (req, res) => {
    const body = parseWith(inviteStaffSchema, req.body);
    res.status(201).json(inviteStaff(db, body, now()));
  });

  router.patch('/staff/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const { role } = parseWith(staffRoleUpdateSchema, req.body);
    res.json(updateStaffRole(db, id, role));
  });

  router.delete('/staff/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    removeStaff(db, id);
    res.status(204).end();
  });

  router.get('/shipping-zones', (_req, res) => {
    res.json({ data: listShippingZones(db) });
  });

  router.post('/shipping-zones', (req, res) => {
    const body = parseWith(shippingZoneSchema, req.body);
    res.status(201).json(createShippingZone(db, body));
  });

  router.put('/shipping-zones/:id', (req, res) => {
    const { id } = parseWith(idParamSchema, req.params);
    const body = parseWith(shippingZoneSchema, req.body);
    res.json(updateShippingZone(db, id, body));
  });

  router.get('/alerts', (_req, res) => {
    res.json({ data: syncAlerts(db, now()) });
  });

  router.post('/alerts/read', (req, res) => {
    const { ids } = parseWith(alertsReadSchema, req.body);
    res.json({ data: markAlertsRead(db, ids, now()) });
  });

  router.get('/notifications', (_req, res) => {
    res.json({ data: listAlerts(db) });
  });

  void z;
  return router;
}
