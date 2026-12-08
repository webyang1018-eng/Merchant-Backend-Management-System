import type { Db } from '../db/index.ts';
import { getMeta } from '../db/index.ts';
import { ApiError } from '../errors.ts';
import { fromCents, toCents } from '../money.ts';

export type CurrencyCode = 'USD' | 'CNY' | 'SGD' | 'EUR' | 'GBP';

export interface StoreSettingsDto {
  storeName: string;
  legalName: string;
  storeHandle: string;
  supportEmail: string;
  supportPhone: string;
  businessAddress: string;
  currency: CurrencyCode;
  timezone: string;
  storefrontLive: boolean;
  taxRate: number;
  freeShippingThreshold: number;
  settlementBank: string;
  autoPayoutSchedule: 'daily' | 'weekly' | 'manual';
  notifications: {
    newOrders: boolean;
    lowStockAlerts: boolean;
    refundRequests: boolean;
    payoutConfirmations: boolean;
    weeklyDigest: boolean;
  };
}

export interface StoreSettingsRow {
  id: number;
  store_name: string;
  legal_name: string;
  store_handle: string;
  support_email: string;
  support_phone: string;
  business_address: string;
  currency: CurrencyCode;
  timezone: string;
  storefront_live: number;
  tax_rate: number;
  free_shipping_threshold_cents: number;
  settlement_bank: string;
  auto_payout_schedule: 'daily' | 'weekly' | 'manual';
  notifications: string;
  updated_at: string;
}

export const DEFAULT_NOTIFICATIONS: StoreSettingsDto['notifications'] = {
  newOrders: true,
  lowStockAlerts: true,
  refundRequests: true,
  payoutConfirmations: true,
  weeklyDigest: false,
};

export function getSettingsRow(db: Db): StoreSettingsRow {
  const row = db.prepare('SELECT * FROM store_settings WHERE id = 1').get() as
    | StoreSettingsRow
    | undefined;
  if (!row) throw new Error('Store settings were not initialised.');
  return row;
}

export function serializeSettings(row: StoreSettingsRow): StoreSettingsDto {
  let notifications = DEFAULT_NOTIFICATIONS;
  try {
    notifications = { ...DEFAULT_NOTIFICATIONS, ...JSON.parse(row.notifications) };
  } catch {
    notifications = DEFAULT_NOTIFICATIONS;
  }
  return {
    storeName: row.store_name,
    legalName: row.legal_name,
    storeHandle: row.store_handle,
    supportEmail: row.support_email,
    supportPhone: row.support_phone,
    businessAddress: row.business_address,
    currency: row.currency,
    timezone: row.timezone,
    storefrontLive: Boolean(row.storefront_live),
    taxRate: Number(row.tax_rate),
    freeShippingThreshold: fromCents(row.free_shipping_threshold_cents),
    settlementBank: row.settlement_bank,
    autoPayoutSchedule: row.auto_payout_schedule,
    notifications,
  };
}

export function getSettings(db: Db): StoreSettingsDto {
  return serializeSettings(getSettingsRow(db));
}

export type SettingsPatch = Partial<Omit<StoreSettingsDto, 'notifications'>> & {
  notifications?: Partial<StoreSettingsDto['notifications']>;
};

export function updateSettings(db: Db, patch: SettingsPatch, now: Date): StoreSettingsDto {
  const current = getSettingsRow(db);
  const merged: StoreSettingsDto = {
    ...serializeSettings(current),
    ...patch,
    notifications: patch.notifications
      ? { ...serializeSettings(current).notifications, ...patch.notifications }
      : serializeSettings(current).notifications,
  };

  if (merged.storeHandle && !/^[a-z0-9-]{2,40}$/i.test(merged.storeHandle)) {
    throw ApiError.validation('Store handle may only contain letters, numbers and dashes.');
  }
  if (merged.taxRate < 0 || merged.taxRate > 100) {
    throw ApiError.validation('Tax rate must be between 0 and 100.');
  }

  db.prepare(
    `UPDATE store_settings SET store_name = ?, legal_name = ?, store_handle = ?, support_email = ?,
       support_phone = ?, business_address = ?, currency = ?, timezone = ?, storefront_live = ?,
       tax_rate = ?, free_shipping_threshold_cents = ?, settlement_bank = ?,
       auto_payout_schedule = ?, notifications = ?, updated_at = ?
     WHERE id = 1`
  ).run(
    merged.storeName,
    merged.legalName,
    merged.storeHandle,
    merged.supportEmail,
    merged.supportPhone,
    merged.businessAddress,
    merged.currency,
    merged.timezone,
    merged.storefrontLive ? 1 : 0,
    merged.taxRate,
    toCents(merged.freeShippingThreshold),
    merged.settlementBank,
    merged.autoPayoutSchedule,
    JSON.stringify(merged.notifications),
    now.toISOString()
  );

  return getSettings(db);
}

export function getAvailableBalance(db: Db): number {
  return fromCents(Number(getMeta(db, 'available_balance_cents') ?? 0));
}
