import type { Db } from '../db/index.ts';
import { ApiError } from '../errors.ts';
import { fromCents, toCents } from '../money.ts';
import { newId } from './promotions.ts';

export type ProductStatus = 'active' | 'draft' | 'archived';
export const PRODUCT_CATEGORIES = [
  'Apparel',
  'Leather Goods',
  'Home & Living',
  'Accessories',
  'Wellness',
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export interface ProductDto {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  status: ProductStatus;
  price: number;
  cost: number;
  stock: number;
  lowStockThreshold: number;
  soldCount: number;
  description: string;
  swatchColor: string;
  updatedAt: string;
}

export interface ProductRow {
  id: string;
  sku: string;
  name: string;
  category: ProductCategory;
  status: ProductStatus;
  price_cents: number;
  cost_cents: number;
  stock: number;
  low_stock_threshold: number;
  sold_count: number;
  description: string;
  swatch_color: string;
  created_at: string;
  updated_at: string;
}

export function serializeProduct(row: ProductRow): ProductDto {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    status: row.status,
    price: fromCents(row.price_cents),
    cost: fromCents(row.cost_cents),
    stock: Number(row.stock),
    lowStockThreshold: Number(row.low_stock_threshold),
    soldCount: Number(row.sold_count),
    description: row.description,
    swatchColor: row.swatch_color,
    updatedAt: row.updated_at,
  };
}

export interface ProductQuery {
  status?: ProductStatus | 'low_stock' | 'out_of_stock';
  category?: ProductCategory;
  search?: string;
  page: number;
  pageSize: number;
  sort?: 'updated_desc' | 'updated_asc' | 'price_desc' | 'price_asc' | 'stock_asc' | 'name_asc';
}

const SORT_SQL: Record<NonNullable<ProductQuery['sort']>, string> = {
  updated_desc: 'updated_at DESC',
  updated_asc: 'updated_at ASC',
  price_desc: 'price_cents DESC',
  price_asc: 'price_cents ASC',
  stock_asc: 'stock ASC',
  name_asc: 'name COLLATE NOCASE ASC',
};

export function listProducts(
  db: Db,
  query: ProductQuery
): { data: ProductDto[]; total: number; page: number; pageSize: number } {
  const where: string[] = ['1 = 1'];
  const params: (string | number)[] = [];

  if (query.status === 'low_stock') {
    where.push("status = 'active' AND stock <= low_stock_threshold AND stock > 0");
  } else if (query.status === 'out_of_stock') {
    where.push('stock <= 0');
  } else if (query.status) {
    where.push('status = ?');
    params.push(query.status);
  }
  if (query.category) {
    where.push('category = ?');
    params.push(query.category);
  }
  if (query.search) {
    where.push('(name LIKE ? OR sku LIKE ? OR description LIKE ?)');
    const term = `%${query.search}%`;
    params.push(term, term, term);
  }

  const whereSql = where.join(' AND ');
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS count FROM products WHERE ${whereSql}`)
    .get(...params) as { count: number };
  const offset = (query.page - 1) * query.pageSize;
  const orderSql = SORT_SQL[query.sort ?? 'updated_desc'];
  const rows = db
    .prepare(`SELECT * FROM products WHERE ${whereSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?`)
    .all(...params, query.pageSize, offset) as unknown as ProductRow[];

  return {
    data: rows.map(serializeProduct),
    total: Number(totalRow.count),
    page: query.page,
    pageSize: query.pageSize,
  };
}

export function getProductRow(db: Db, id: string): ProductRow | undefined {
  return db.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined;
}

export function getProduct(db: Db, id: string): ProductDto {
  const row = getProductRow(db, id);
  if (!row) throw ApiError.notFound('Product', id);
  return serializeProduct(row);
}

export interface ProductInput {
  sku: string;
  name: string;
  category: ProductCategory;
  status: ProductStatus;
  price: number;
  cost: number;
  stock: number;
  lowStockThreshold: number;
  description: string;
  swatchColor: string;
}

function assertUniqueSku(db: Db, sku: string, excludeId?: string): void {
  const row = db
    .prepare('SELECT id FROM products WHERE sku = ? COLLATE NOCASE')
    .get(sku.trim()) as { id: string } | undefined;
  if (row && row.id !== excludeId) {
    throw ApiError.conflict(`SKU "${sku}" is already used by another product.`);
  }
}

export function createProduct(db: Db, input: ProductInput, now: Date): ProductDto {
  assertUniqueSku(db, input.sku);
  const id = newId('prod');
  const ts = now.toISOString();
  db.prepare(
    `INSERT INTO products (id, sku, name, category, status, price_cents, cost_cents, stock,
       low_stock_threshold, sold_count, description, swatch_color, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
  ).run(
    id,
    input.sku.trim().toUpperCase(),
    input.name.trim(),
    input.category,
    input.status,
    toCents(input.price),
    toCents(input.cost),
    Math.max(0, Math.trunc(input.stock)),
    Math.max(0, Math.trunc(input.lowStockThreshold)),
    input.description.trim(),
    input.swatchColor,
    ts,
    ts
  );
  return getProduct(db, id);
}

export function updateProduct(
  db: Db,
  id: string,
  input: ProductInput,
  now: Date
): ProductDto {
  const row = getProductRow(db, id);
  if (!row) throw ApiError.notFound('Product', id);
  assertUniqueSku(db, input.sku, id);
  db.prepare(
    `UPDATE products SET sku = ?, name = ?, category = ?, status = ?, price_cents = ?,
       cost_cents = ?, stock = ?, low_stock_threshold = ?, description = ?, swatch_color = ?,
       updated_at = ?
     WHERE id = ?`
  ).run(
    input.sku.trim().toUpperCase(),
    input.name.trim(),
    input.category,
    input.status,
    toCents(input.price),
    toCents(input.cost),
    Math.max(0, Math.trunc(input.stock)),
    Math.max(0, Math.trunc(input.lowStockThreshold)),
    input.description.trim(),
    input.swatchColor,
    now.toISOString(),
    id
  );
  return getProduct(db, id);
}

export function adjustStock(
  db: Db,
  id: string,
  newStock: number,
  now: Date
): ProductDto {
  const row = getProductRow(db, id);
  if (!row) throw ApiError.notFound('Product', id);
  db.prepare('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?').run(
    Math.max(0, Math.trunc(newStock)),
    now.toISOString(),
    id
  );
  return getProduct(db, id);
}

export function deleteProducts(db: Db, ids: string[]): { deleted: number } {
  if (ids.length === 0) throw ApiError.validation('Provide at least one product id.');
  const placeholders = ids.map(() => '?').join(', ');
  const result = db.prepare(`DELETE FROM products WHERE id IN (${placeholders})`).run(...ids);
  return { deleted: Number(result.changes) };
}

export function bulkProductStatus(
  db: Db,
  ids: string[],
  status: ProductStatus,
  now: Date
): { updated: number } {
  if (ids.length === 0) throw ApiError.validation('Provide at least one product id.');
  const placeholders = ids.map(() => '?').join(', ');
  const result = db
    .prepare(`UPDATE products SET status = ?, updated_at = ? WHERE id IN (${placeholders})`)
    .run(status, now.toISOString(), ...ids);
  return { updated: Number(result.changes) };
}
