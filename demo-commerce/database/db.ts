import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface ProductRow {
  id: string;
  sku: string;
  name: string;
  description: string;
  price_cents: number;
  stock: number;
  category: string;
  image_badge: string;
}

export interface OrderRow {
  id: string;
  customer_name: string;
  customer_email: string;
  total_cents: number;
  currency: string;
  status: 'PENDING' | 'PAYMENT_PROCESSING' | 'PAID' | 'PAYMENT_FAILED' | 'CANCELLED';
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderItemRow {
  id: number;
  order_id: string;
  product_id: string;
  quantity: number;
  unit_price_cents: number;
}

export interface PaymentRow {
  id: string;
  order_id: string;
  amount_cents: number;
  currency: string;
  status: 'INITIATED' | 'SUCCEEDED' | 'DECLINED' | 'TIMEOUT' | 'FAILED';
  idempotency_key: string;
  failure_code: string | null;
  failure_reason: string | null;
  correlation_id: string;
  created_at: string;
  updated_at: string;
}

const DEFAULT_PRODUCTS: ProductRow[] = [
  {
    id: 'prod-k8s-hoodie',
    sku: 'DEV-HOODIE-01',
    name: 'Cloud-Native SRE Hoodie',
    description: 'Heavyweight charcoal fleece built for 3 AM incident response shifts.',
    price_cents: 6800,
    stock: 45,
    category: 'Apparel',
    image_badge: 'SRE',
  },
  {
    id: 'prod-mech-keycap',
    sku: 'HW-KEYCAP-02',
    name: 'PagerDuty Red Esc Keycap Set',
    description: 'PBT artisan keycap set with emergency incident red Escape and F1-F12 legends.',
    price_cents: 3400,
    stock: 120,
    category: 'Hardware',
    image_badge: 'KEY',
  },
  {
    id: 'prod-observability-mug',
    sku: 'ACC-MUG-03',
    name: '99.99% Uptime Insulated Mug',
    description: 'Double-walled stainless mug that keeps coffee warm through full post-mortems.',
    price_cents: 2600,
    stock: 80,
    category: 'Accessories',
    image_badge: 'SLA',
  },
  {
    id: 'prod-runbook-notebook',
    sku: 'DOC-BOOK-04',
    name: 'Distributed Systems Field Notebook',
    description: 'Dot-grid hardcover notebook with quick-reference HTTP status & latency tables.',
    price_cents: 1900,
    stock: 200,
    category: 'Stationery',
    image_badge: 'DOC',
  },
];

let dbInstance: DatabaseSync | null = null;

export function getDb(customPath?: string): DatabaseSync {
  if (dbInstance && !customPath) return dbInstance;

  const resolvedPath =
    customPath ||
    process.env.COMMERCE_DB_PATH ||
    path.resolve(__dirname, 'commerce.db');

  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  const migrationPath = path.resolve(__dirname, 'migrations/001_init.sql');
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  db.exec(migrationSql);

  const migrationExists = db
    .prepare('SELECT version FROM schema_migrations WHERE version = ?')
    .get('001_init');
  if (!migrationExists) {
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
      '001_init',
      new Date().toISOString()
    );
  }

  const productCount = db.prepare('SELECT COUNT(*) as cnt FROM products').get() as { cnt: number };
  if (productCount.cnt === 0) {
    const insert = db.prepare(
      'INSERT INTO products (id, sku, name, description, price_cents, stock, category, image_badge) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const p of DEFAULT_PRODUCTS) {
      insert.run(p.id, p.sku, p.name, p.description, p.price_cents, p.stock, p.category, p.image_badge);
    }
  }

  if (!customPath) dbInstance = db;
  return db;
}
