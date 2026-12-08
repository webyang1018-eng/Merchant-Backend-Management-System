/**
 * OpenAPI 3.1 description of the merchant console API.
 * Kept hand-written (no build step) so `/docs` always matches the routes.
 */

const money = { type: 'number', example: 429.46 } as const;

const errorResponse = {
  description: 'Request failed',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string' },
              details: { nullable: true },
            },
          },
        },
      },
    },
  },
} as const;

const pagination = [
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
  { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 20 } },
] as const;

const productSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', example: 'prod-01' },
    sku: { type: 'string', example: 'HL-LG-104' },
    name: { type: 'string' },
    category: {
      type: 'string',
      enum: ['Apparel', 'Leather Goods', 'Home & Living', 'Accessories', 'Wellness'],
    },
    status: { type: 'string', enum: ['active', 'draft', 'archived'] },
    price: money,
    cost: money,
    stock: { type: 'integer' },
    lowStockThreshold: { type: 'integer' },
    soldCount: { type: 'integer' },
    description: { type: 'string' },
    swatchColor: { type: 'string', example: '#92400E' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
} as const;

const orderSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    orderNumber: { type: 'string', example: '#HL-1048' },
    customerId: { type: 'string', nullable: true },
    customerName: { type: 'string' },
    customerEmail: { type: 'string' },
    shippingAddress: { type: 'string' },
    channel: {
      type: 'string',
      enum: ['Online Store', 'POS Retail', 'Mobile App', 'Wholesale B2B'],
    },
    paymentMethod: { type: 'string' },
    status: {
      type: 'string',
      enum: [
        'pending_payment',
        'to_fulfill',
        'shipped',
        'delivered',
        'refund_requested',
        'refunded',
        'cancelled',
      ],
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          productId: { type: 'string' },
          sku: { type: 'string' },
          name: { type: 'string' },
          unitPrice: money,
          quantity: { type: 'integer' },
        },
      },
    },
    subtotal: money,
    discount: money,
    shippingFee: money,
    tax: money,
    total: money,
    carrier: { type: 'string', nullable: true },
    trackingNumber: { type: 'string', nullable: true },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
    events: { type: 'array', items: { type: 'object' } },
  },
} as const;

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Mercato Merchant Console API',
    version: '1.0.0',
    description:
      'REST backend for the React merchant console: catalogue, orders and fulfillment, CRM, promotions, finance and store settings. Amounts are decimal numbers in the store currency; the database stores integer cents.',
  },
  servers: [{ url: '/api/v1', description: 'Versioned API root' }],
  tags: [
    { name: 'Analytics' },
    { name: 'Orders' },
    { name: 'Products' },
    { name: 'Customers' },
    { name: 'Promotions' },
    { name: 'Finance' },
    { name: 'Store' },
    { name: 'Admin' },
  ],
  components: {
    securitySchemes: {
      ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'x-api-key' },
    },
    schemas: { Product: productSchema, Order: orderSchema },
  },
  security: [{ ApiKeyAuth: [] }],
  paths: {
    '/overview': {
      get: {
        tags: ['Analytics'],
        summary: 'Dashboard KPIs, revenue series, channel breakdown and top products',
        parameters: [
          { name: 'range', in: 'query', schema: { type: 'string', enum: ['7d', '30d', '90d', '12m'], default: '30d' } },
        ],
        responses: { '200': { description: 'Overview payload' }, '422': errorResponse },
      },
    },
    '/overview/kpis': {
      get: { tags: ['Analytics'], summary: 'Only the KPI block', responses: { '200': { description: 'KPIs' } } },
    },
    '/products': {
      get: {
        tags: ['Products'],
        summary: 'List products with filtering, search, sorting and pagination',
        parameters: [
          ...pagination,
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['active', 'draft', 'archived', 'low_stock', 'out_of_stock'] } },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['updated_desc', 'updated_asc', 'price_desc', 'price_asc', 'stock_asc', 'name_asc'] } },
        ],
        responses: {
          '200': {
            description: 'Paginated products',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: { type: 'array', items: { $ref: '#/components/schemas/Product' } },
                    total: { type: 'integer' },
                    page: { type: 'integer' },
                    pageSize: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        tags: ['Products'],
        summary: 'Create a product',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/Product' } } },
        },
        responses: {
          '201': { description: 'Created product' },
          '409': { description: 'Duplicate SKU' },
          '422': errorResponse,
        },
      },
    },
    '/products/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      get: { tags: ['Products'], summary: 'Fetch one product', responses: { '200': { description: 'Product' }, '404': errorResponse } },
      put: { tags: ['Products'], summary: 'Replace a product', responses: { '200': { description: 'Updated product' } } },
    },
    '/products/{id}/stock': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      patch: {
        tags: ['Products'],
        summary: 'Adjust inventory to an absolute value',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', required: ['newStock'], properties: { newStock: { type: 'integer', minimum: 0 } } },
            },
          },
        },
        responses: { '200': { description: 'Updated product' } },
      },
    },
    '/products/bulk/status': {
      patch: {
        tags: ['Products'],
        summary: 'Publish, archive or draft many products at once',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  ids: { type: 'array', items: { type: 'string' } },
                  status: { type: 'string', enum: ['active', 'draft', 'archived'] },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Count of updated rows' } },
      },
    },
    '/products/bulk/delete': {
      post: {
        tags: ['Products'],
        summary: 'Delete many products',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } } },
            },
          },
        },
        responses: { '200': { description: 'Delete count' } },
      },
    },
    '/orders': {
      get: {
        tags: ['Orders'],
        summary: 'List orders',
        parameters: [
          ...pagination,
          { name: 'status', in: 'query', schema: { type: 'string' } },
          { name: 'channel', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['newest', 'oldest', 'total_desc', 'total_asc'] } },
        ],
        responses: { '200': { description: 'Paginated orders + actionable count' } },
      },
      post: {
        tags: ['Orders'],
        summary: 'Create a manual order (prices, promo, stock and ledger are server side)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['customerId', 'items', 'channel', 'paymentMethod'],
                properties: {
                  customerId: { type: 'string' },
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: { productId: { type: 'string' }, quantity: { type: 'integer', minimum: 1 } },
                    },
                  },
                  channel: { type: 'string' },
                  paymentMethod: { type: 'string' },
                  markPaid: { type: 'boolean', default: true },
                  promoCode: { type: 'string', nullable: true },
                  shippingAddress: { type: 'string' },
                  shippingFee: money,
                  note: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'Created order' },
          '409': { description: 'Insufficient stock' },
          '422': { description: 'Validation or promo error' },
        },
      },
    },
    '/orders/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      get: { tags: ['Orders'], summary: 'Fetch an order with items and timeline', responses: { '200': { description: 'Order' }, '404': errorResponse } },
    },
    '/orders/{id}/capture': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      post: { tags: ['Orders'], summary: 'Capture payment for a pending order', responses: { '200': { description: 'Order' }, '409': errorResponse } },
    },
    '/orders/{id}/ship': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      post: {
        tags: ['Orders'],
        summary: 'Mark as shipped (generates a tracking number when omitted)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['carrier'],
                properties: { carrier: { type: 'string' }, trackingNumber: { type: 'string' } },
              },
            },
          },
        },
        responses: { '200': { description: 'Order' } },
      },
    },
    '/orders/bulk/ship': {
      post: {
        tags: ['Orders'],
        summary: 'Ship many orders, skipping ones in the wrong status',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  orderIds: { type: 'array', items: { type: 'string' } },
                  carrier: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: '{ shipped, skipped }' } },
      },
    },
    '/orders/{id}/deliver': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      post: {
        tags: ['Orders'],
        summary: 'Confirm delivery and settle the pending charge into the balance',
        responses: { '200': { description: '{ order, settled }' } },
      },
    },
    '/orders/{id}/refund': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      post: {
        tags: ['Orders'],
        summary: 'Refund or cancel an order, optionally restocking inventory',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  targetStatus: { type: 'string', enum: ['refunded', 'cancelled'] },
                  reason: { type: 'string' },
                  restock: { type: 'boolean', default: true },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Order' }, '409': errorResponse },
      },
    },
    '/orders/{id}/notes': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      post: {
        tags: ['Orders'],
        summary: 'Append an internal note to the order timeline',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', properties: { note: { type: 'string' }, actor: { type: 'string' } } },
            },
          },
        },
        responses: { '201': { description: 'Order' } },
      },
    },
    '/customers': {
      get: {
        tags: ['Customers'],
        summary: 'List customers with segment filter and search',
        parameters: [
          ...pagination,
          { name: 'segment', in: 'query', schema: { type: 'string', enum: ['VIP', 'Returning', 'New', 'At Risk'] } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['recent', 'spend_desc', 'orders_desc', 'name_asc'] } },
        ],
        responses: { '200': { description: 'Paginated customers' } },
      },
      post: { tags: ['Customers'], summary: 'Create a customer', responses: { '201': { description: 'Customer' } } },
    },
    '/customers/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      get: { tags: ['Customers'], summary: 'Fetch one customer', responses: { '200': { description: 'Customer' } } },
      put: { tags: ['Customers'], summary: 'Update tags, notes and segment', responses: { '200': { description: 'Customer' } } },
    },
    '/customers/{id}/orders': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      get: { tags: ['Customers'], summary: 'Order history for the customer drawer', responses: { '200': { description: 'Orders' } } },
    },
    '/promotions': {
      get: { tags: ['Promotions'], summary: 'List coupons (status auto-advances by date)', responses: { '200': { description: 'Promotions' } } },
      post: { tags: ['Promotions'], summary: 'Create a coupon', responses: { '201': { description: 'Promotion' }, '409': { description: 'Duplicate code' } } },
    },
    '/promotions/validate': {
      post: {
        tags: ['Promotions'],
        summary: 'Validate a promo code against a subtotal (live feedback in the order modal)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['code', 'subtotal'],
                properties: {
                  code: { type: 'string' },
                  subtotal: money,
                  shippingFee: money,
                },
              },
            },
          },
        },
        responses: { '200': { description: '{ valid, discount, adjustedShipping }' }, '422': { description: 'Promo rejected with a reason' } },
      },
    },
    '/promotions/quote': {
      post: {
        tags: ['Promotions'],
        summary: 'Server-side order quote (subtotal, discount, tax, total) before checkout',
        responses: { '200': { description: 'Quote' }, '409': { description: 'Insufficient stock' } },
      },
    },
    '/promotions/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      get: { tags: ['Promotions'], summary: 'Fetch a coupon', responses: { '200': { description: 'Promotion' } } },
      put: { tags: ['Promotions'], summary: 'Update a coupon', responses: { '200': { description: 'Promotion' } } },
      delete: { tags: ['Promotions'], summary: 'Delete a coupon', responses: { '204': { description: 'Deleted' } } },
    },
    '/promotions/{id}/toggle': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      post: { tags: ['Promotions'], summary: 'Pause or resume a coupon', responses: { '200': { description: 'Promotion' } } },
    },
    '/finance/summary': {
      get: { tags: ['Finance'], summary: 'Balances: available, pending settlement, in transit, paid out', responses: { '200': { description: 'Summary' } } },
    },
    '/finance/payouts': {
      get: { tags: ['Finance'], summary: 'Payout history', responses: { '200': { description: 'Payouts' } } },
      post: {
        tags: ['Finance'],
        summary: 'Request a withdrawal (Standard ACH or Instant Transfer)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['amount', 'method'],
                properties: {
                  amount: money,
                  method: { type: 'string', enum: ['Standard ACH', 'Instant Transfer'] },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Payout' }, '422': { description: 'Insufficient balance' } },
      },
    },
    '/finance/payouts/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      patch: {
        tags: ['Finance'],
        summary: 'Advance a payout: processing → in_transit → paid',
        responses: { '200': { description: 'Payout' } },
      },
    },
    '/finance/ledger': {
      get: {
        tags: ['Finance'],
        summary: 'Transaction ledger',
        parameters: [
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['all', 'charge', 'refund', 'payout'], default: 'all' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 200 } },
        ],
        responses: { '200': { description: 'Ledger entries' } },
      },
    },
    '/finance/ledger.csv': {
      get: { tags: ['Finance'], summary: 'CSV statement of the ledger', responses: { '200': { description: 'text/csv attachment' } } },
    },
    '/store/settings': {
      get: { tags: ['Store'], summary: 'Store profile, currency, tax, notifications', responses: { '200': { description: 'Settings' } } },
      patch: { tags: ['Store'], summary: 'Partially update store settings', responses: { '200': { description: 'Settings' }, '422': errorResponse } },
    },
    '/store/staff': {
      get: { tags: ['Store'], summary: 'Team directory with roles', responses: { '200': { description: 'Staff' } } },
      post: { tags: ['Store'], summary: 'Invite a teammate', responses: { '201': { description: 'Staff member' }, '409': { description: 'Duplicate email' } } },
    },
    '/store/staff/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      patch: { tags: ['Store'], summary: 'Change a role', responses: { '200': { description: 'Staff member' } } },
      delete: { tags: ['Store'], summary: 'Revoke access', responses: { '204': { description: 'Removed' } } },
    },
    '/store/shipping-zones': {
      get: { tags: ['Store'], summary: 'Shipping zones', responses: { '200': { description: 'Zones' } } },
      post: { tags: ['Store'], summary: 'Create a shipping zone', responses: { '201': { description: 'Zone' } } },
    },
    '/store/shipping-zones/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      put: { tags: ['Store'], summary: 'Update a shipping zone', responses: { '200': { description: 'Zone' } } },
    },
    '/store/alerts': {
      get: { tags: ['Store'], summary: 'Operational alerts derived from live store state', responses: { '200': { description: 'Alerts' } } },
    },
    '/store/alerts/read': {
      post: {
        tags: ['Store'],
        summary: 'Mark alerts as read ("all" or a list of ids)',
        responses: { '200': { description: 'Alerts' } },
      },
    },
    '/admin/status': {
      get: { tags: ['Admin'], summary: 'Database status and row counts', responses: { '200': { description: 'Status' } } },
    },
    '/admin/reset': {
      post: { tags: ['Admin'], summary: 'Wipe and reseed the demo store', responses: { '200': { description: 'Reset' }, '403': errorResponse } },
    },
  },
} as const;
