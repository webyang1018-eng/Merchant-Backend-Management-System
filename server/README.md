# Mercato Merchant API

Node.js REST backend for the React merchant console. No hosted database or cloud
account required — it runs on **Express 5**, **SQLite** (Node's built-in
`node:sqlite`, no native build step) and **Zod** validation.

```
server/
├── src/
│   ├── index.ts            # boot: config → SQLite → seed → listen
│   ├── app.ts              # express app factory (used by tests too)
│   ├── config.ts           # env driven configuration
│   ├── openapi.ts          # OpenAPI 3.1 document served at /openapi.json
│   ├── db/
│   │   ├── schema.ts       # DDL + schema version
│   │   ├── index.ts        # openDatabase / transaction / meta helpers
│   │   └── seed.ts         # loads the demo store (same data as the UI)
│   ├── services/           # business logic, one file per domain
│   ├── routes/             # thin HTTP adapters
│   ├── validation/         # Zod request schemas
│   └── middleware/         # logging, api key, error handling
└── test/api.test.ts        # 18 supertest integration tests
```

## Quick start

```bash
npm install                 # once
npm run dev:api             # http://localhost:4000  (watch mode)
npm run start:api           # production-style start
```

The first boot creates `data/mercato.sqlite` (git-ignored) and seeds it with the
demo store: 12 products, 12 orders, 10 customers, 6 coupons, payouts, ledger,
staff and shipping zones.

| URL | What |
| --- | --- |
| `http://localhost:4000/api/v1` | REST root |
| `http://localhost:4000/docs` | Swagger UI (self-hosted, works offline) |
| `http://localhost:4000/openapi.json` | OpenAPI 3.1 spec |
| `http://localhost:4000/health` | Liveness + seed timestamp |

Then point the console at it (see below):

```bash
# terminal 1
npm run dev:api
# terminal 2
npm run dev
```

## Configuration

Copy `.env.example` to `.env` and adjust. Everything has a safe default.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | HTTP port |
| `HOST` | `0.0.0.0` | Bind address |
| `DATABASE_FILE` | `data/mercato.sqlite` | SQLite path, `:memory:` for ephemeral |
| `CORS_ORIGIN` | `*` | Comma separated origins |
| `API_KEY` | _(unset)_ | When set, every `/api/v1` call needs `x-api-key` |
| `AUTO_SEED` | `true` | Seed an empty database on boot |
| `ALLOW_ADMIN_RESET` | `true` | Enables `POST /api/v1/admin/reset` |

## Endpoints

All routes are relative to `/api/v1`.

### Analytics
| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/overview?range=7d\|30d\|90d\|12m` | KPIs, revenue/order series, channel split, top products, recent orders |
| `GET` | `/overview/kpis?range=…` | KPI block only |

### Orders
| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/orders` | `page`, `pageSize`, `status` (`open`/`refund_cancelled` shorthands), `channel`, `search`, `sort` |
| `GET` | `/orders/:id` | Items + timeline events |
| `POST` | `/orders` | Manual order — **server prices it**: promo, tax and stock come from the DB |
| `POST` | `/orders/:id/capture` | `pending_payment → to_fulfill`, writes a pending ledger charge |
| `POST` | `/orders/:id/ship` | Carrier + optional tracking (auto-generated when omitted) |
| `POST` | `/orders/bulk/ship` | Ships eligible orders, returns `{ shipped, skipped }` |
| `POST` | `/orders/:id/deliver` | `shipped → delivered`, settles the charge into the balance |
| `POST` | `/orders/:id/refund` | `{ targetStatus: refunded\|cancelled, reason, restock }` |
| `POST` | `/orders/:id/notes` | Internal timeline note with actor |

The order state machine is enforced server-side; invalid moves return
`409 INVALID_TRANSITION`, missing stock `409 INSUFFICIENT_STOCK`.

### Products
`GET /products` (filters incl. `low_stock` / `out_of_stock`, search, sort,
pagination), `GET /products/:id`, `POST /products`, `PUT /products/:id`,
`PATCH /products/:id/stock`, `PATCH /products/bulk/status`,
`POST /products/bulk/delete`.

### Customers
`GET /customers` (segment tabs, search, sort), `GET /customers/:id`,
`GET /customers/:id/orders`, `POST /customers`, `PUT /customers/:id`.

### Promotions
`GET /promotions`, `GET /promotions/:id`, `POST /promotions`,
`PUT /promotions/:id`, `POST /promotions/:id/toggle`, `DELETE /promotions/:id`,
plus two pricing helpers:

- `POST /promotions/validate` → `{ valid, discount, adjustedShipping }`, or
  `422 PROMO_INVALID` with `details.kind` = `unknown | inactive | window | limit | min`
- `POST /promotions/quote` → full order quote (subtotal, discount, shipping, tax, total)

Coupon status is derived from its validity window on read (`active`,
`scheduled`, `expired`) while `paused` always wins, so a list call never mutates
rows.

### Finance
`GET /finance/summary`, `GET /finance/payouts`, `POST /finance/payouts`,
`PATCH /finance/payouts/:id` (advance `processing → in_transit → paid`),
`GET /finance/ledger?type=…`, `GET /finance/ledger.csv`.

### Store
`GET /store`, `GET|PATCH /store/settings`, `GET|POST /store/staff`,
`PATCH|DELETE /store/staff/:id`, `GET|POST /store/shipping-zones`,
`PUT /store/shipping-zones/:id`, `GET /store/alerts`, `POST /store/alerts/read`.

### Admin
`GET /admin/status`, `POST /admin/reset` (wipe + reseed, mirrors the console's
"reset demo data" action).

## Error format

Every failure uses one envelope, so the UI can map codes to localized strings:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Retail price cannot be negative.",
    "details": [{ "path": "price", "message": "Retail price cannot be negative." }]
  }
}
```

Codes: `VALIDATION_ERROR` (422), `NOT_FOUND` (404), `CONFLICT` (409),
`INSUFFICIENT_STOCK` (409), `INVALID_TRANSITION` (409), `PROMO_INVALID` (422),
`INSUFFICIENT_FUNDS` (422), `UNAUTHORIZED` (401), `INTERNAL_ERROR` (500).

## Data model notes

- Money is stored as integer cents (`price_cents`, `total_cents`, …) and exposed
  as decimals, so no floating point drift in totals.
- Enum-like columns carry `CHECK` constraints; the API cannot persist a status
  the UI does not know about.
- Order lines, timeline events and tags live in their own tables
  (`order_items`, `order_events`) so partial refunds and audits can be added
  without migrations to a JSON blob.
- Available balance and the seed timestamp live in a `meta` key/value table.

## Connecting the React console

`src/` still runs on `localStorage` + seed data, so the frontend keeps working
with no backend. To switch it over, add `VITE_API_BASE_URL` and rewrite
`MerchantContext` to fetch:

```bash
# .env.local (frontend)
VITE_API_BASE_URL=http://localhost:4000/api/v1
# optional: VITE_API_KEY=… when API_KEY is enabled on the server
```

```ts
// src/api/client.ts (sketch)
const BASE = import.meta.env.VITE_API_BASE_URL ?? '';
const KEY = import.meta.env.VITE_API_KEY;

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(KEY ? { 'x-api-key': KEY } : {}),
      ...init.headers,
    },
  });
  if (!res.ok) throw await res.json();
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  overview: (range: string) => request(`/overview?range=${range}`),
  orders: (query: string) => request(`/orders?${query}`),
  createOrder: (body: unknown) =>
    request('/orders', { method: 'POST', body: JSON.stringify(body) }),
  // …
};
```

The Vite dev server can proxy it instead of using CORS:

```ts
// vite.config.ts
server: { proxy: { '/api': 'http://localhost:4000' } }
```

## Tests

```bash
npm run test:api        # 18 supertest cases against an in-memory database
npm run typecheck:api   # tsc --noEmit with strict + NodeNext resolution
npm test                # whole suite (UI + reducer + API)
```

Covered: seeding, pagination/filtering, product CRUD + bulk actions, server-side
order pricing (promo + free shipping + tax), stock deduction, insufficient
stock, the order state machine, balance settlement on delivery, bulk shipping
skip logic, idempotent refunds with restock, promo validation reasons, coupon
lifecycle, payout limits and status advance, CSV export, settings validation,
staff/zones/alerts, api-key guard and error envelopes.

## Not included (deliberate)

- Authentication/authorization: `x-api-key` is a stop-gap. JWT + role-scoped
  tokens is the next step (the `staff` table already carries roles).
- Partial refunds and RMA: the ledger and order tables are ready for it, the
  endpoint currently refunds the full amount.
- Webhooks, email delivery, real carrier labels and payment-gateway capture are
  simulated.
- Node's `node:sqlite` is still flagged experimental; the API surface used here
  is stable enough for local/single-node deployments. For Postgres, keep the
  service layer and swap the three files under `src/db/`.
