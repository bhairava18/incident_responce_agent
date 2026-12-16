import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { getDb, type OrderItemRow, type OrderRow, type PaymentRow, type ProductRow } from '../database/db';
import { emitIncidentToOnCallMind, structuredLog } from '../shared/incidentEmitter';

const recentLogs: string[] = [];

function pushLog(level: 'INFO' | 'WARN' | 'ERROR', message: string, meta: Record<string, unknown> = {}) {
  const line = structuredLog('order-service', level, message, meta);
  recentLogs.push(line);
  if (recentLogs.length > 40) recentLogs.shift();
}

export function createOrderApp(options?: { dbPath?: string; paymentServiceUrl?: string }) {
  const db = getDb(options?.dbPath);
  const paymentUrl =
    options?.paymentServiceUrl || process.env.PAYMENT_SERVICE_URL || 'http://localhost:4002';

  const app = express();
  const rawCors = process.env.CORS_ORIGIN?.trim();
  const corsOrigins =
    !rawCors || rawCors === '*'
      ? '*'
      : rawCors.split(',').map((s) => s.trim());
  app.use(cors({ origin: corsOrigins }));
  app.use(express.json());

  app.get('/api/health', async (_req, res) => {
    let dbOk = false;
    try {
      db.prepare('SELECT 1').get();
      dbOk = true;
    } catch {
      dbOk = false;
    }

    let paymentHealth: { ok: boolean; status: string } = { ok: false, status: 'unreachable' };
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 1500);
      const r = await fetch(`${paymentUrl}/api/health`, { signal: controller.signal });
      clearTimeout(t);
      const json = (await r.json()) as { ok?: boolean; status?: string };
      paymentHealth = { ok: Boolean(json.ok), status: json.status || (r.ok ? 'healthy' : 'down') };
    } catch {
      paymentHealth = { ok: false, status: 'unreachable' };
    }

    const overallHealthy = dbOk && paymentHealth.ok;
    res.status(dbOk ? 200 : 503).json({
      ok: overallHealthy,
      service: 'order-service',
      status: overallHealthy ? 'healthy' : 'degraded',
      database: dbOk ? 'connected' : 'error',
      paymentService: paymentHealth,
    });
  });

  app.get('/api/products', (_req, res) => {
    const products = db.prepare('SELECT * FROM products ORDER BY price_cents DESC').all() as unknown as ProductRow[];
    res.json({ ok: true, products });
  });

  app.get('/api/products/:id', (req, res) => {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id) as unknown as
      | ProductRow
      | undefined;
    if (!product) {
      res.status(404).json({ ok: false, error: 'Product not found' });
      return;
    }
    res.json({ ok: true, product });
  });

  app.get('/api/orders', (_req, res) => {
    const orders = db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 50').all() as unknown as OrderRow[];
    const enriched = orders.map((order) => {
      const items = db
        .prepare('SELECT * FROM order_items WHERE order_id = ?')
        .all(order.id) as unknown as OrderItemRow[];
      const payments = db
        .prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY created_at DESC')
        .all(order.id) as unknown as PaymentRow[];
      return { ...order, items, payments };
    });
    res.json({ ok: true, orders: enriched });
  });

  app.get('/api/orders/:id', (req, res) => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as unknown as
      | OrderRow
      | undefined;
    if (!order) {
      res.status(404).json({ ok: false, error: 'Order not found' });
      return;
    }
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id) as unknown as OrderItemRow[];
    const payments = db
      .prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY created_at DESC')
      .all(order.id) as unknown as PaymentRow[];
    res.json({ ok: true, order: { ...order, items, payments } });
  });

  app.post('/api/orders', (req, res) => {
    const idempotencyKey =
      (req.headers['idempotency-key'] as string) || (req.body?.idempotencyKey as string) || null;
    const { customerName, customerEmail, items } = req.body as {
      customerName?: string;
      customerEmail?: string;
      items?: Array<{ productId: string; quantity: number }>;
    };

    if (idempotencyKey) {
      const existing = db
        .prepare('SELECT * FROM orders WHERE idempotency_key = ?')
        .get(idempotencyKey) as unknown as OrderRow | undefined;
      if (existing) {
        const existingItems = db
          .prepare('SELECT * FROM order_items WHERE order_id = ?')
          .all(existing.id) as unknown as OrderItemRow[];
        pushLog('INFO', 'Idempotent order creation replayed', { orderId: existing.id, idempotencyKey });
        res.status(200).json({ ok: true, replayed: true, order: { ...existing, items: existingItems } });
        return;
      }
    }

    if (!customerName?.trim() || !customerEmail?.trim() || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({
        ok: false,
        error: 'customerName, customerEmail, and at least one item are required.',
      });
      return;
    }

    let totalCents = 0;
    const resolvedItems: Array<{ product: ProductRow; quantity: number }> = [];
    for (const item of items) {
      if (!item.productId || !Number.isInteger(item.quantity) || item.quantity <= 0) {
        res.status(400).json({ ok: false, error: 'Each item requires a valid productId and positive quantity.' });
        return;
      }
      const product = db
        .prepare('SELECT * FROM products WHERE id = ?')
        .get(item.productId) as unknown as ProductRow | undefined;
      if (!product) {
        res.status(404).json({ ok: false, error: `Product not found: ${item.productId}` });
        return;
      }
      totalCents += product.price_cents * item.quantity;
      resolvedItems.push({ product, quantity: item.quantity });
    }

    const orderId = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      db.prepare(
        'INSERT INTO orders (id, customer_name, customer_email, total_cents, currency, status, idempotency_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(orderId, customerName.trim(), customerEmail.trim(), totalCents, 'USD', 'PENDING', idempotencyKey, now, now);

      const insertItem = db.prepare(
        'INSERT INTO order_items (order_id, product_id, quantity, unit_price_cents) VALUES (?, ?, ?, ?)'
      );
      for (const { product, quantity } of resolvedItems) {
        insertItem.run(orderId, product.id, quantity, product.price_cents);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ ok: false, error: (err as Error).message });
      return;
    }

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as unknown as OrderRow;
    const orderItems = db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(orderId) as unknown as OrderItemRow[];
    pushLog('INFO', 'Order created', { orderId, totalCents });
    res.status(201).json({ ok: true, order: { ...order, items: orderItems } });
  });

  app.post('/api/orders/:id/pay', async (req, res) => {
    const orderId = req.params.id;
    const correlationId = `corr-${crypto.randomUUID().slice(0, 8)}`;
    const idempotencyKey =
      (req.headers['idempotency-key'] as string) ||
      (req.body?.idempotencyKey as string) ||
      `pay-${orderId}-${Date.now()}`;

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as unknown as
      | OrderRow
      | undefined;
    if (!order) {
      res.status(404).json({ ok: false, error: 'Order not found' });
      return;
    }

    if (order.status === 'PAID') {
      const existingSuccess = db
        .prepare("SELECT * FROM payments WHERE order_id = ? AND status = 'SUCCEEDED' LIMIT 1")
        .get(orderId) as unknown as PaymentRow | undefined;
      res.json({
        ok: true,
        replayed: true,
        order,
        payment: existingSuccess,
      });
      return;
    }

    // Check if this exact payment idempotency key already succeeded
    const existingByKey = db
      .prepare('SELECT * FROM payments WHERE order_id = ? AND idempotency_key = ?')
      .get(orderId, idempotencyKey) as unknown as PaymentRow | undefined;

    if (existingByKey && existingByKey.status === 'SUCCEEDED') {
      res.json({ ok: true, replayed: true, order, payment: existingByKey });
      return;
    }

    const paymentId = existingByKey?.id || `PAY-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();

    if (!existingByKey) {
      db.prepare(
        'INSERT INTO payments (id, order_id, amount_cents, currency, status, idempotency_key, correlation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(paymentId, orderId, order.total_cents, order.currency, 'INITIATED', idempotencyKey, correlationId, now, now);
    }

    db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(
      'PAYMENT_PROCESSING',
      now,
      orderId
    );

    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), 2500);

    try {
      const payRes = await fetch(`${paymentUrl}/api/payments/charge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
          'X-Correlation-Id': correlationId,
        },
        body: JSON.stringify({
          orderId,
          amountCents: order.total_cents,
          currency: order.currency,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutTimer);

      const payJson = (await payRes.json()) as {
        ok: boolean;
        status?: string;
        errorCode?: string;
        error?: string;
      };
      const doneAt = new Date().toISOString();

      if (payRes.ok && payJson.ok) {
        db.exec('BEGIN');
        db.prepare('UPDATE payments SET status = ?, updated_at = ? WHERE id = ?').run(
          'SUCCEEDED',
          doneAt,
          paymentId
        );
        db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(
          'PAID',
          doneAt,
          orderId
        );
        db.exec('COMMIT');

        const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as unknown as OrderRow;
        const updatedPayment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as unknown as PaymentRow;
        pushLog('INFO', 'Order payment completed', { orderId, paymentId, correlationId });
        res.json({ ok: true, order: updatedOrder, payment: updatedPayment });
        return;
      }

      const failStatus =
        payJson.status === 'TIMEOUT'
          ? 'TIMEOUT'
          : payJson.errorCode === 'PAYMENT_DECLINED'
          ? 'DECLINED'
          : 'FAILED';

      db.exec('BEGIN');
      db.prepare(
        'UPDATE payments SET status = ?, failure_code = ?, failure_reason = ?, updated_at = ? WHERE id = ?'
      ).run(failStatus, payJson.errorCode || 'PAYMENT_ERROR', payJson.error || 'Payment failed', doneAt, paymentId);
      db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(
        'PAYMENT_FAILED',
        doneAt,
        orderId
      );
      db.exec('COMMIT');

      pushLog('ERROR', `Payment failed for ${orderId}: ${payJson.errorCode}`, {
        orderId,
        paymentId,
        correlationId,
        errorCode: payJson.errorCode,
      });

      const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as unknown as OrderRow;
      const updatedPayment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as unknown as PaymentRow;

      res.status(payRes.status >= 400 ? payRes.status : 502).json({
        ok: false,
        errorCode: payJson.errorCode || 'PAYMENT_FAILED',
        error: payJson.error || 'Payment failed',
        order: updatedOrder,
        payment: updatedPayment,
      });
    } catch (err) {
      clearTimeout(timeoutTimer);
      const isAbort = (err as Error).name === 'AbortError';
      const doneAt = new Date().toISOString();
      const failureCode = isAbort ? 'ORDER_TO_PAYMENT_TIMEOUT' : 'PAYMENT_SERVICE_UNREACHABLE';
      const failureReason = isAbort
        ? 'Order-service timed out waiting for payment-service (>2500ms).'
        : `Order-service failed to reach payment-service: ${(err as Error).message}`;

      db.exec('BEGIN');
      db.prepare(
        'UPDATE payments SET status = ?, failure_code = ?, failure_reason = ?, updated_at = ? WHERE id = ?'
      ).run(isAbort ? 'TIMEOUT' : 'FAILED', failureCode, failureReason, doneAt, paymentId);
      db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(
        'PAYMENT_FAILED',
        doneAt,
        orderId
      );
      db.exec('COMMIT');

      pushLog('ERROR', failureReason, { orderId, paymentId, correlationId, errorCode: failureCode });
      void emitIncidentToOnCallMind({
        fingerprint: `order-service:${failureCode}`,
        service: 'order-service',
        severity: 'P1',
        errorCode: failureCode,
        errorMessage: failureReason,
        logs: recentLogs.slice(-8),
        correlationId,
        healthStatus: 'degraded',
        environmentConfig: { paymentUrl, timeoutMs: 2500 },
      });

      const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as unknown as OrderRow;
      const updatedPayment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as unknown as PaymentRow;

      res.status(504).json({
        ok: false,
        errorCode: failureCode,
        error: failureReason,
        order: updatedOrder,
        payment: updatedPayment,
      });
    }
  });

  app.post('/api/admin/remediate', (req, res) => {
    const { action, approvedBy } = req.body as { action?: string; approvedBy?: string };
    if (action === 'restore_db_pool' || action === 'restart_service') {
      pushLog('INFO', `Order-service remediation executed: ${action}`, { approvedBy: approvedBy || 'operator' });
      res.json({ ok: true, action, service: 'order-service' });
      return;
    }
    res.status(400).json({ ok: false, error: `Unsupported remediation action: ${action}` });
  });

  return app;
}

const isMain = process.argv[1]?.endsWith('order-service\\index.ts') ||
  process.argv[1]?.endsWith('order-service/index.ts');

if (isMain) {
  const port = Number(process.env.ORDER_SERVICE_PORT) || 4001;
  const app = createOrderApp();
  app.listen(port, () => {
    structuredLog('order-service', 'INFO', `Order service listening on http://localhost:${port}`);
  });
}
