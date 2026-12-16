import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOrderApp } from '../order-service/index';
import { createPaymentApp } from '../payment-service/index';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

const ONCALLMIND_PORT = 3099;
const ORDER_PORT = 4091;
const PAYMENT_PORT = 4092;

const ONCALLMIND_URL = `http://127.0.0.1:${ONCALLMIND_PORT}`;
const ORDER_URL = `http://127.0.0.1:${ORDER_PORT}`;
const PAYMENT_URL = `http://127.0.0.1:${PAYMENT_PORT}`;

async function waitForHealth(url: string, timeoutMs = 10000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function run() {
  const tmpDb = path.join(os.tmpdir(), `demo-commerce-test-${Date.now()}.db`);
  process.env.ONCALLMIND_WEBHOOK_URL = `${ONCALLMIND_URL}/api/incidents/ingest`;
  process.env.ORDER_SERVICE_URL = ORDER_URL;
  process.env.PAYMENT_SERVICE_URL = PAYMENT_URL;

  // Start isolated OnCallMind subprocess (in simulation/live mode depending on .env)
  const tsxCli = path.join(rootDir, 'node_modules/tsx/dist/cli.mjs');
  const onCallProc: ChildProcess = spawn(process.execPath, [tsxCli, 'server/index.ts'], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(ONCALLMIND_PORT),
      ORDER_SERVICE_URL: ORDER_URL,
      PAYMENT_SERVICE_URL: PAYMENT_URL,
      // Force deterministic simulation mode for fast, repeatable automated tests
      HINDSIGHT_API_KEY: '',
      GROQ_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const paymentApp = createPaymentApp();
  const paymentServer = paymentApp.listen(PAYMENT_PORT);

  const orderApp = createOrderApp({ dbPath: tmpDb, paymentServiceUrl: PAYMENT_URL });
  const orderServer = orderApp.listen(ORDER_PORT);

  let passed = 0;
  async function test(name: string, fn: () => Promise<void>) {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}]: ${name}`);
  }

  try {
    await waitForHealth(`${ONCALLMIND_URL}/api/health`);
    await waitForHealth(`${ORDER_URL}/api/health`);
    await waitForHealth(`${PAYMENT_URL}/api/health`);

    await test('Seed synthetic historical memories (16 records) into Hindsight', async () => {
      const res = await fetch(`${ONCALLMIND_URL}/api/seed`, { method: 'POST' });
      const json = (await res.json()) as { ok: boolean; seededCount: number };
      assert.equal(json.ok, true);
      assert.ok(json.seededCount >= 15, `Expected >=15 seeds, got ${json.seededCount}`);
    });

    let firstOrderId = '';
    await test('Order creation + idempotency prevents duplicate orders', async () => {
      const idemKey = `test-order-${Date.now()}`;
      const body = {
        customerName: 'Test User',
        customerEmail: 'test@example.com',
        items: [{ productId: 'prod-k8s-hoodie', quantity: 1 }],
      };
      const r1 = await fetch(`${ORDER_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
        body: JSON.stringify(body),
      });
      const j1 = (await r1.json()) as { ok: boolean; order: { id: string } };
      assert.equal(r1.status, 201);
      firstOrderId = j1.order.id;

      const r2 = await fetch(`${ORDER_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
        body: JSON.stringify(body),
      });
      const j2 = (await r2.json()) as { ok: boolean; replayed?: boolean; order: { id: string } };
      assert.equal(r2.status, 200);
      assert.equal(j2.replayed, true);
      assert.equal(j2.order.id, firstOrderId);
    });

    await test('Successful payment & payment retry idempotency', async () => {
      const payKey = `pay-idem-${firstOrderId}`;
      const p1 = await fetch(`${ORDER_URL}/api/orders/${firstOrderId}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': payKey },
      });
      const pj1 = (await p1.json()) as { ok: boolean; order: { status: string }; payment: { id: string } };
      assert.equal(pj1.ok, true);
      assert.equal(pj1.order.status, 'PAID');

      const p2 = await fetch(`${ORDER_URL}/api/orders/${firstOrderId}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': payKey },
      });
      const pj2 = (await p2.json()) as { ok: boolean; replayed?: boolean; payment: { id: string } };
      assert.equal(pj2.ok, true);
      assert.equal(pj2.replayed, true);
      assert.equal(pj2.payment.id, pj1.payment.id);
    });

    await test('Payment declined (402) does NOT mark order PAID', async () => {
      await fetch(`${PAYMENT_URL}/api/admin/scenario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: 'declined' }),
      });
      const ordRes = await fetch(`${ORDER_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Decline User',
          customerEmail: 'decline@example.com',
          items: [{ productId: 'prod-observability-mug', quantity: 1 }],
        }),
      });
      const ordJson = (await ordRes.json()) as { order: { id: string } };
      const payRes = await fetch(`${ORDER_URL}/api/orders/${ordJson.order.id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const payJson = (await payRes.json()) as { ok: boolean; order: { status: string } };
      assert.equal(payRes.status, 402);
      assert.equal(payJson.ok, false);
      assert.equal(payJson.order.status, 'PAYMENT_FAILED');

      await fetch(`${PAYMENT_URL}/api/admin/scenario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: 'success' }),
      });
    });

    let inc1Id = '';
    await test('Incident 1 (bad_config): auto-ingested, Hindsight RECALL+REFLECT, human approval, verify & RETAIN', async () => {
      await fetch(`${PAYMENT_URL}/api/admin/scenario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: 'bad_config' }),
      });

      const ordRes = await fetch(`${ORDER_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Incident1 User',
          customerEmail: 'inc1@example.com',
          items: [{ productId: 'prod-mech-keycap', quantity: 1 }],
        }),
      });
      const ordJson = (await ordRes.json()) as { order: { id: string } };
      const payRes = await fetch(`${ORDER_URL}/api/orders/${ordJson.order.id}/pay`, { method: 'POST' });
      assert.equal(payRes.status, 500);

      // Wait briefly for async webhook ingestion
      await new Promise((r) => setTimeout(r, 300));
      const incRes = await fetch(`${ONCALLMIND_URL}/api/incidents`);
      const incJson = (await incRes.json()) as {
        incidents: Array<{
          incidentId: string;
          errorCode: string;
          status: string;
          hindsightTrace: { recalledMemories: unknown[] };
          diagnosisWithMemory: {
            confidence: string;
            proposedRemediation: { action: string };
          };
          diagnosisStateless: {
            confidence: string;
            proposedRemediation: { action: string };
          };
        }>;
      };

      const inc1 = incJson.incidents.find((i) => i.errorCode === 'PAYMENT_CONFIG_ERROR');
      assert.ok(inc1, 'Expected PAYMENT_CONFIG_ERROR incident to be auto-ingested');
      inc1Id = inc1.incidentId;
      assert.equal(inc1.status, 'AWAITING_APPROVAL');
      assert.ok(inc1.hindsightTrace.recalledMemories.length > 0, 'Expected Hindsight RECALL hits');
      assert.equal(inc1.diagnosisWithMemory.proposedRemediation.action, 'restore_good_config');
      assert.equal(inc1.diagnosisStateless.proposedRemediation.action, 'restart_service');

      // Trigger duplicate failure to verify deduplication
      await fetch(`${ORDER_URL}/api/orders/${ordJson.order.id}/pay`, { method: 'POST' });
      await new Promise((r) => setTimeout(r, 250));
      const dedupRes = await fetch(`${ONCALLMIND_URL}/api/incidents`);
      const dedupJson = (await dedupRes.json()) as {
        incidents: Array<{ incidentId: string; occurrenceCount: number }>;
      };
      const updatedInc1 = dedupJson.incidents.find((i) => i.incidentId === inc1Id);
      assert.ok(updatedInc1 && updatedInc1.occurrenceCount >= 2, 'Expected deduplicated occurrenceCount >= 2');

      // Approve remediation
      const appRes = await fetch(`${ONCALLMIND_URL}/api/incidents/${inc1Id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvedBy: 'Maya Lin' }),
      });
      const appJson = (await appRes.json()) as {
        ok: boolean;
        incident: { status: string; retainedInHindsight: boolean };
      };
      assert.equal(appJson.ok, true);
      assert.equal(appJson.incident.status, 'REMEDIATED_UNVERIFIED');
      assert.equal(appJson.incident.retainedInHindsight, false);

      // Verify recovery & retain
      const verRes = await fetch(`${ONCALLMIND_URL}/api/incidents/${inc1Id}/verify`, { method: 'POST' });
      const verJson = (await verRes.json()) as {
        ok: boolean;
        incident: {
          status: string;
          retainedInHindsight: boolean;
          verification: { paymentHealthOk: boolean; orderHealthOk: boolean; testPaymentOk: boolean };
        };
      };
      assert.equal(verJson.incident.verification.paymentHealthOk, true);
      assert.equal(verJson.incident.verification.orderHealthOk, true);
      assert.equal(verJson.incident.verification.testPaymentOk, true);
      assert.equal(verJson.incident.status, 'RESOLVED_VERIFIED');
      assert.equal(verJson.incident.retainedInHindsight, true);
    });

    await test('Incident 2 (timeout): related pattern adapts remediation, approves, verifies, retains', async () => {
      await fetch(`${PAYMENT_URL}/api/admin/scenario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: 'timeout' }),
      });

      const ordRes = await fetch(`${ORDER_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Incident2 User',
          customerEmail: 'inc2@example.com',
          items: [{ productId: 'prod-k8s-hoodie', quantity: 1 }],
        }),
      });
      const ordJson = (await ordRes.json()) as { order: { id: string } };
      const payRes = await fetch(`${ORDER_URL}/api/orders/${ordJson.order.id}/pay`, { method: 'POST' });
      const payJson = (await payRes.json()) as { ok: boolean; order: { status: string } };
      assert.equal(payJson.ok, false);
      assert.equal(payJson.order.status, 'PAYMENT_FAILED');

      await new Promise((r) => setTimeout(r, 300));
      const incRes = await fetch(`${ONCALLMIND_URL}/api/incidents`);
      const incJson = (await incRes.json()) as {
        incidents: Array<{
          incidentId: string;
          errorCode: string;
          diagnosisWithMemory: { proposedRemediation: { action: string } };
        }>;
      };
      const inc2 = incJson.incidents.find((i) => i.errorCode.includes('TIMEOUT'));
      assert.ok(inc2, 'Expected TIMEOUT incident to be auto-ingested');
      assert.equal(inc2.diagnosisWithMemory.proposedRemediation.action, 'disable_failure_scenario');

      await fetch(`${ONCALLMIND_URL}/api/incidents/${inc2.incidentId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvedBy: 'Maya Lin' }),
      });
      const verRes = await fetch(`${ONCALLMIND_URL}/api/incidents/${inc2.incidentId}/verify`, {
        method: 'POST',
      });
      const verJson = (await verRes.json()) as {
        incident: { status: string; retainedInHindsight: boolean };
      };
      assert.equal(verJson.incident.status, 'RESOLVED_VERIFIED');
      assert.equal(verJson.incident.retainedInHindsight, true);
    });

    await test('Human rejection workflow rejects without executing remediation', async () => {
      await fetch(`${PAYMENT_URL}/api/admin/scenario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: 'unavailable' }),
      });
      const ordRes = await fetch(`${ORDER_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Reject User',
          customerEmail: 'reject@example.com',
          items: [{ productId: 'prod-runbook-notebook', quantity: 1 }],
        }),
      });
      const ordJson = (await ordRes.json()) as { order: { id: string } };
      await fetch(`${ORDER_URL}/api/orders/${ordJson.order.id}/pay`, { method: 'POST' });
      await new Promise((r) => setTimeout(r, 300));

      const incRes = await fetch(`${ONCALLMIND_URL}/api/incidents`);
      const incJson = (await incRes.json()) as {
        incidents: Array<{ incidentId: string; errorCode: string }>;
      };
      const inc3 = incJson.incidents.find((i) => i.errorCode === 'PAYMENT_SERVICE_UNAVAILABLE');
      assert.ok(inc3);

      const rejRes = await fetch(`${ONCALLMIND_URL}/api/incidents/${inc3.incidentId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rejectedBy: 'Alex Rivera', notes: 'Wait for upstream status' }),
      });
      const rejJson = (await rejRes.json()) as { incident: { status: string } };
      assert.equal(rejJson.incident.status, 'REJECTED');
    });

    await test('Evaluation endpoint reports actual measured Stateless vs Hindsight results', async () => {
      const evalRes = await fetch(`${ONCALLMIND_URL}/api/evaluation`);
      const evalJson = (await evalRes.json()) as {
        ok: boolean;
        measuredFromLiveIncidents: number;
        verifiedRecoveries: number;
        hindsightHighConfidenceCount: number;
        statelessHighConfidenceCount: number;
      };
      assert.equal(evalJson.ok, true);
      assert.equal(evalJson.measuredFromLiveIncidents, 3);
      assert.equal(evalJson.verifiedRecoveries, 2);
      assert.equal(evalJson.hindsightHighConfidenceCount, 3);
      assert.equal(evalJson.statelessHighConfidenceCount, 0);
      console.log('EVALUATION REPORT:', JSON.stringify(evalJson));
    });

    console.log(`\nALL ${passed} END-TO-END TESTS PASSED!`);
  } finally {
    paymentServer.close();
    orderServer.close();
    onCallProc.kill();
    try {
      fs.unlinkSync(tmpDb);
    } catch {
      // ignore
    }
  }
}

run().catch((err) => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});
