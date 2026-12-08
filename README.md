# Merchant Backend Management System

A full-featured merchant backend console built with **React 19**, **TypeScript**, **Vite**, and **Tailwind CSS**.

## Features

- **Executive Overview**: Time-range analytics (`7D`, `30D`, `90D`, `12M`), interactive SVG revenue and order volume chart, channel attribution breakdown, operational action queue, recent orders, and top products.
- **Order Management & Fulfillment**: Status filtering, search, batch shipping, CSV export, manual order creation (with live promo code & inventory deduction), and an order inspection drawer supporting payment capture, shipment tracking, delivery confirmation, refunds/cancellations (with optional restock), and staff timeline notes.
- **Products & Inventory**: Catalog CRUD with SKU auto-generation, real-time gross margin and unit profit calculation, low/out-of-stock filtering, quick inventory adjustments, bulk actions, and CSV export.
- **Customer CRM**: Segment filtering (`VIP`, `Returning`, `New`, `At Risk`), lifetime spend & order metrics, new customer creation, editable tags & account notes, and linked order history.
- **Promotions & Coupons**: Percentage, fixed-amount, and free-shipping discount codes with redemption progress bars, validity dates, pause/resume controls, and one-click code copy.
- **Finance & Payouts**: Available balance, pending settlement tracking, standard and instant bank withdrawal workflow, payout history, transaction ledger, and CSV statement export.
- **Bilingual Internationalization (中文 / English)**: Instant `EN` / `中文` switching from the top bar, store settings, or command palette (`⌘K`), strongly typed translation dictionaries with full placeholder parity, browser language detection, `localStorage` persistence, `<html lang>` & page title updates, and locale-aware dates, compact currency units, chart labels, CSV headers, and operational statuses.
- **Store Settings & RBAC**: Store profile, console language (`English` / `简体中文`) & currency localization (`USD`, `CNY`, `SGD`, `EUR`, `GBP`), storefront live/maintenance toggle, configurable tax and regional shipping zones, staff invites & role management, operational alert toggles, and demo data reset.
- **Global Productivity**: Command palette (`⌘K` / `Ctrl+K`), actionable header alert center, and automatic `localStorage` persistence.

## Getting Started

```bash
npm install
npm run dev
```

## Scripts

Frontend:

- `npm run dev` — Start the Vite dev server on port `5173`
- `npm run build` — Type-check and build the production bundle
- `npm run preview` — Preview the production build on port `4173`
- `npm test` — Run the whole Vitest suite (UI, reducer, API)
- `npm run typecheck` — TypeScript checks for the React app

Backend (see [`server/README.md`](server/README.md)):

- `npm run dev:api` — Start the REST API on port `4000` in watch mode
- `npm run start:api` — Start the API once (production style)
- `npm run test:api` — Run the 18 API integration tests
- `npm run typecheck:api` — TypeScript checks for the server

## Backend API

`server/` contains a ready-to-run REST backend built with **Express 5**,
**SQLite** (Node's built-in `node:sqlite`, no native build step) and **Zod**.
It seeds itself with the same demo store the console ships with, so the frontend
keeps working from `localStorage` while you migrate.

- Endpoints: catalogue, orders & fulfillment state machine, CRM, coupons with
  server-side pricing, finance/payouts, ledger CSV, store settings, staff, zones
  and alerts — 45+ routes under `/api/v1`
- Live docs: `http://localhost:4000/docs` (self-hosted Swagger UI) and
  `http://localhost:4000/openapi.json`
- Money is stored as integer cents, order totals are always priced server-side,
  and every error shares one `{ error: { code, message, details } }` envelope

```bash
npm run dev:api   # http://localhost:4000/docs
npm run dev       # http://localhost:5173
```
