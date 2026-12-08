import { z } from 'zod';

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
});

export const idParamSchema = z.object({ id: z.string().min(1) });

export const productStatusSchema = z.enum(['active', 'draft', 'archived']);
export const productCategorySchema = z.enum([
  'Apparel',
  'Leather Goods',
  'Home & Living',
  'Accessories',
  'Wellness',
]);

export const productQuerySchema = paginationSchema.extend({
  status: z.enum(['active', 'draft', 'archived', 'low_stock', 'out_of_stock']).optional(),
  category: productCategorySchema.optional(),
  search: z.string().trim().optional(),
  sort: z
    .enum(['updated_desc', 'updated_asc', 'price_desc', 'price_asc', 'stock_asc', 'name_asc'])
    .optional(),
});

export const productInputSchema = z.object({
  sku: z.string().trim().min(1, 'SKU is required.').max(40),
  name: z.string().trim().min(1, 'Product name is required.').max(160),
  category: productCategorySchema,
  status: productStatusSchema.default('draft'),
  price: z.coerce.number().min(0, 'Retail price cannot be negative.'),
  cost: z.coerce.number().min(0, 'Unit cost cannot be negative.'),
  stock: z.coerce.number().int().min(0).default(0),
  lowStockThreshold: z.coerce.number().int().min(0).default(5),
  description: z.string().max(2000).default(''),
  swatchColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Swatch colour must be a hex value like #0F766E.')
    .default('#0F766E'),
});

export const stockAdjustSchema = z.object({
  newStock: z.coerce.number().int().min(0),
});

export const bulkIdsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'Provide at least one id.'),
});

export const bulkStatusSchema = bulkIdsSchema.extend({
  status: productStatusSchema,
});

export const customerSegmentSchema = z.enum(['VIP', 'Returning', 'New', 'At Risk']);

export const customerQuerySchema = paginationSchema.extend({
  segment: customerSegmentSchema.optional(),
  search: z.string().trim().optional(),
  sort: z.enum(['recent', 'spend_desc', 'orders_desc', 'name_asc']).optional(),
});

export const customerInputSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required.').max(120),
  email: z.string().trim().email('A valid email address is required.'),
  phone: z.string().trim().max(40).optional(),
  city: z.string().trim().max(80).optional(),
  country: z.string().trim().max(80).optional(),
  segment: customerSegmentSchema.optional(),
  tags: z.array(z.string().trim().min(1)).max(20).optional(),
  notes: z.string().max(4000).optional(),
});

export const orderStatusSchema = z.enum([
  'pending_payment',
  'to_fulfill',
  'shipped',
  'delivered',
  'refund_requested',
  'refunded',
  'cancelled',
]);

export const salesChannelSchema = z.enum([
  'Online Store',
  'POS Retail',
  'Mobile App',
  'Wholesale B2B',
]);

export const orderQuerySchema = paginationSchema.extend({
  status: z
    .enum([
      'pending_payment',
      'to_fulfill',
      'shipped',
      'delivered',
      'refund_requested',
      'refunded',
      'cancelled',
      'open',
      'refund_cancelled',
    ])
    .optional(),
  channel: salesChannelSchema.optional(),
  search: z.string().trim().optional(),
  sort: z.enum(['newest', 'oldest', 'total_desc', 'total_asc']).optional(),
});

export const createOrderSchema = z.object({
  customerId: z.string().min(1),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.coerce.number().int().min(1),
      })
    )
    .min(1, 'An order needs at least one line item.'),
  channel: salesChannelSchema,
  paymentMethod: z.string().trim().min(1),
  markPaid: z.boolean().default(true),
  promoCode: z.string().trim().max(40).optional().nullable(),
  shippingAddress: z.string().trim().max(400).optional(),
  shippingFee: z.coerce.number().min(0).default(0),
  note: z.string().trim().max(2000).optional(),
});

export const shipOrderSchema = z.object({
  carrier: z.string().trim().min(1, 'Carrier is required.'),
  trackingNumber: z.string().trim().max(60).optional(),
});

export const bulkShipSchema = z.object({
  orderIds: z.array(z.string().min(1)).min(1),
  carrier: z.string().trim().min(1),
});

export const refundOrderSchema = z.object({
  targetStatus: z.enum(['refunded', 'cancelled']),
  reason: z.string().trim().max(600).optional(),
  restock: z.boolean().default(true),
});

export const orderNoteSchema = z.object({
  note: z.string().trim().min(1, 'A note cannot be empty.').max(2000),
  actor: z.string().trim().max(120).optional(),
});

export const promotionTypeSchema = z.enum(['percentage', 'fixed', 'free_shipping']);
export const promotionStatusSchema = z.enum(['active', 'scheduled', 'paused', 'expired']);

export const promotionInputSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, 'Promo code must have at least 2 characters.')
      .max(32)
      .regex(/^[A-Za-z0-9_-]+$/, 'Promo codes may only contain letters, numbers, - and _.'),
    title: z.string().trim().min(1, 'Campaign name is required.').max(160),
    type: promotionTypeSchema,
    value: z.coerce.number().min(0).default(0),
    minOrderAmount: z.coerce.number().min(0).default(0),
    usageLimit: z.coerce.number().int().min(1).nullable().optional(),
    status: promotionStatusSchema.default('scheduled'),
    startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be YYYY-MM-DD.'),
    endsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be YYYY-MM-DD.'),
  })
  .refine((data) => data.endsAt >= data.startsAt, {
    message: 'End date must be on or after the start date.',
    path: ['endsAt'],
  })
  .refine((data) => data.type !== 'percentage' || (data.value > 0 && data.value <= 100), {
    message: 'Percentage discounts must be between 0 and 100.',
    path: ['value'],
  })
  .refine((data) => data.type !== 'fixed' || data.value > 0, {
    message: 'Fixed discounts must be greater than zero.',
    path: ['value'],
  });

export const payoutSchema = z.object({
  amount: z.coerce.number().positive('Payout amount must be greater than zero.'),
  method: z.enum(['Standard ACH', 'Instant Transfer']),
});

export const payoutStatusSchema = z.object({
  status: z.enum(['paid', 'in_transit', 'processing']),
});

export const staffRoleSchema = z.enum([
  'Owner',
  'Store Manager',
  'Fulfillment Specialist',
  'Finance Analyst',
  'Support Agent',
]);

export const inviteStaffSchema = z.object({
  name: z.string().trim().min(1, 'Teammate name is required.').max(120),
  email: z.string().trim().email('A valid email address is required.'),
  role: staffRoleSchema,
});

export const staffRoleUpdateSchema = z.object({ role: staffRoleSchema });

export const shippingZoneSchema = z.object({
  name: z.string().trim().min(1, 'Zone name is required.').max(120),
  regions: z.string().trim().min(1, 'Regions are required.').max(400),
  standardRate: z.coerce.number().min(0),
  expressRate: z.coerce.number().min(0),
  estimatedDays: z.string().trim().min(1).max(60),
  enabled: z.boolean().default(true),
});

export const currencySchema = z.enum(['USD', 'CNY', 'SGD', 'EUR', 'GBP']);

export const settingsPatchSchema = z.object({
  storeName: z.string().trim().min(1).max(120).optional(),
  legalName: z.string().trim().max(160).optional(),
  storeHandle: z.string().trim().max(40).optional(),
  supportEmail: z.string().trim().email().optional(),
  supportPhone: z.string().trim().max(40).optional(),
  businessAddress: z.string().trim().max(300).optional(),
  currency: currencySchema.optional(),
  timezone: z.string().trim().max(80).optional(),
  storefrontLive: z.boolean().optional(),
  taxRate: z.coerce.number().min(0).max(100).optional(),
  freeShippingThreshold: z.coerce.number().min(0).optional(),
  settlementBank: z.string().trim().max(160).optional(),
  autoPayoutSchedule: z.enum(['daily', 'weekly', 'manual']).optional(),
  notifications: z
    .object({
      newOrders: z.boolean().optional(),
      lowStockAlerts: z.boolean().optional(),
      refundRequests: z.boolean().optional(),
      payoutConfirmations: z.boolean().optional(),
      weeklyDigest: z.boolean().optional(),
    })
    .optional(),
});

export const alertsReadSchema = z.object({
  ids: z.union([z.literal('all'), z.array(z.string().min(1))]),
});

export const overviewQuerySchema = z.object({
  range: z.enum(['7d', '30d', '90d', '12m']).default('30d'),
});

export const ledgerQuerySchema = z.object({
  type: z.enum(['all', 'charge', 'refund', 'payout']).default('all'),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});
