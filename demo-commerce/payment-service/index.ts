import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { emitIncidentToOnCallMind, structuredLog } from '../shared/incidentEmitter';

export type PaymentScenario =
  | 'success'
  | 'declined'
  | 'timeout'
  | 'unavailable'
  | 'http_500'
  | 'db_failure'
  | 'bad_config';

interface PaymentServiceState {
  scenario: PaymentScenario;
  gatewayMode: string;
  settlementCurrency: string;
  timeoutMs: number;
  maxPoolSize: number;
  recentLogs: string[];
  lastRestartAt: string;
}

const GOOD_DEFAULTS = {
  gatewayMode: process.env.PAYMENT_GATEWAY_MODE || 'sandbox-v2',
  settlementCurrency: process.env.PAYMENT_SETTLEMENT_CURRENCY || 'USD',
  timeoutMs: Number(process.env.PAYMENT_TIMEOUT_MS) || 2500,
  maxPoolSize: Number(process.env.PAYMENT_MAX_POOL_SIZE) || 20,
};

const state: PaymentServiceState = {
  scenario: 'success',
  ...GOOD_DEFAULTS,
  recentLogs: [],
  lastRestartAt: new Date().toISOString(),
};

// Idempotency cache in payment-service so retries with same key never double-charge
const processedPayments = new Map<
  string,
  {
    paymentId: string;
    status: 'SUCCEEDED' | 'DECLINED';
    amountCents: number;
    currency: string;
    correlationId: string;
  }
>();

function pushLog(level: 'INFO' | 'WARN' | 'ERROR', message: string, meta: Record<string, unknown> = {}) {
  const line = structuredLog('payment-service', level, message, meta);
  state.recentLogs.push(line);
  if (state.recentLogs.length > 40) state.recentLogs.shift();
}

function getSafeConfig() {
  return {
    scenario: state.scenario,
    gatewayMode: state.gatewayMode,
    settlementCurrency: state.settlementCurrency,
    timeoutMs: state.timeoutMs,
    maxPoolSize: state.maxPoolSize,
    lastRestartAt: state.lastRestartAt,
  };
}

function isConfigValid(): { valid: boolean; reason?: string } {
  if (state.gatewayMode !== 'sandbox-v2') {
    return {
      valid: false,
      reason: `Invalid PAYMENT_GATEWAY_MODE="${state.gatewayMode}". Expected "sandbox-v2".`,
    };
  }
  if (!['USD', 'EUR', 'GBP'].includes(state.settlementCurrency)) {
    return {
      valid: false,
      reason: `Unsupported PAYMENT_SETTLEMENT_CURRENCY="${state.settlementCurrency}".`,
    };
  }
  if (state.maxPoolSize < 5) {
    return {
      valid: false,
      reason: `PAYMENT_MAX_POOL_SIZE=${state.maxPoolSize} is below minimum safe threshold (5).`,
    };
  }
  return { valid: true };
}

export function createPaymentApp() {
  const app = express();
  const rawCors = process.env.CORS_ORIGIN?.trim();
  const corsOrigins =
    !rawCors || rawCors === '*'
      ? '*'
      : rawCors.split(',').map((s) => s.trim());
  app.use(cors({ origin: corsOrigins }));
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    const cfgCheck = isConfigValid();
    if (state.scenario === 'unavailable' || state.scenario === 'db_failure') {
      res.status(503).json({
        ok: false,
        service: 'payment-service',
        status: 'down',
        scenario: state.scenario,
        config: getSafeConfig(),
      });
      return;
    }
    if (!cfgCheck.valid || state.scenario === 'bad_config' || state.scenario === 'timeout' || state.scenario === 'http_500') {
      res.status(200).json({
        ok: false,
        service: 'payment-service',
        status: 'degraded',
        reason: cfgCheck.reason || `Active fault scenario: ${state.scenario}`,
        config: getSafeConfig(),
      });
      return;
    }
    res.json({
      ok: true,
      service: 'payment-service',
      status: 'healthy',
      config: getSafeConfig(),
    });
  });

  app.get('/api/admin/config', (_req, res) => {
    res.json({ ok: true, config: getSafeConfig(), recentLogs: state.recentLogs.slice(-15) });
  });

  app.post('/api/admin/scenario', (req, res) => {
    const {
      scenario,
      gatewayMode,
      settlementCurrency,
      timeoutMs,
      maxPoolSize,
    } = req.body as Partial<{
      scenario: PaymentScenario;
      gatewayMode: string;
      settlementCurrency: string;
      timeoutMs: number;
      maxPoolSize: number;
    }>;

    if (scenario) state.scenario = scenario;
    if (typeof gatewayMode === 'string') state.gatewayMode = gatewayMode;
    if (typeof settlementCurrency === 'string') state.settlementCurrency = settlementCurrency;
    if (typeof timeoutMs === 'number') state.timeoutMs = timeoutMs;
    if (typeof maxPoolSize === 'number') state.maxPoolSize = maxPoolSize;

    // If bad_config scenario is selected without explicit bad fields, inject realistic misconfig
    if (scenario === 'bad_config' && !gatewayMode) {
      state.gatewayMode = 'legacy-v1-deprecated';
    }
    if (scenario === 'success' && !gatewayMode) {
      state.gatewayMode = GOOD_DEFAULTS.gatewayMode;
      state.settlementCurrency = GOOD_DEFAULTS.settlementCurrency;
      state.timeoutMs = GOOD_DEFAULTS.timeoutMs;
      state.maxPoolSize = GOOD_DEFAULTS.maxPoolSize;
    }

    pushLog('WARN', 'Payment scenario/configuration updated', { ...getSafeConfig() });
    res.json({ ok: true, config: getSafeConfig() });
  });

  // Allowlisted controlled remediation executor for payment-service
  app.post('/api/admin/remediate', (req, res) => {
    const { action, approvedBy } = req.body as { action?: string; approvedBy?: string };
    const actor = approvedBy || 'unknown-operator';

    switch (action) {
      case 'restore_good_config':
        state.gatewayMode = GOOD_DEFAULTS.gatewayMode;
        state.settlementCurrency = GOOD_DEFAULTS.settlementCurrency;
        state.timeoutMs = GOOD_DEFAULTS.timeoutMs;
        state.maxPoolSize = GOOD_DEFAULTS.maxPoolSize;
        if (state.scenario === 'bad_config') state.scenario = 'success';
        pushLog('INFO', 'Remediation executed: restore_good_config', { approvedBy: actor });
        res.json({ ok: true, action, config: getSafeConfig() });
        return;

      case 'disable_failure_scenario':
        state.scenario = 'success';
        state.gatewayMode = GOOD_DEFAULTS.gatewayMode;
        state.settlementCurrency = GOOD_DEFAULTS.settlementCurrency;
        state.timeoutMs = GOOD_DEFAULTS.timeoutMs;
        state.maxPoolSize = GOOD_DEFAULTS.maxPoolSize;
        pushLog('INFO', 'Remediation executed: disable_failure_scenario', { approvedBy: actor });
        res.json({ ok: true, action, config: getSafeConfig() });
        return;

      case 'reset_connection_pool':
        state.maxPoolSize = Math.max(GOOD_DEFAULTS.maxPoolSize, 25);
        if (state.scenario === 'db_failure') state.scenario = 'success';
        pushLog('INFO', 'Remediation executed: reset_connection_pool', { approvedBy: actor });
        res.json({ ok: true, action, config: getSafeConfig() });
        return;

      case 'restart_service':
        state.lastRestartAt = new Date().toISOString();
        if (state.scenario === 'unavailable' || state.scenario === 'http_500' || state.scenario === 'timeout') {
          state.scenario = 'success';
        }
        pushLog('INFO', 'Remediation executed: restart_service', { approvedBy: actor });
        res.json({ ok: true, action, config: getSafeConfig() });
        return;

      default:
        res.status(400).json({
          ok: false,
          error: `Action "${action}" is not in the allowlisted remediation actions.`,
        });
    }
  });

  app.post('/api/payments/charge', async (req, res) => {
    const correlationId =
      (req.headers['x-correlation-id'] as string) || `corr-${crypto.randomUUID().slice(0, 8)}`;
    const idempotencyKey =
      (req.headers['idempotency-key'] as string) || (req.body?.idempotencyKey as string) || '';
    const { orderId, amountCents, currency = 'USD' } = req.body as {
      orderId?: string;
      amountCents?: number;
      currency?: string;
    };

    // Never accept or store raw card numbers / CVV
    if ('cardNumber' in (req.body || {}) || 'cvv' in (req.body || {})) {
      res.status(400).json({
        ok: false,
        errorCode: 'SENSITIVE_DATA_REJECTED',
        error: 'Simulated payment-service does not accept raw card numbers or CVV.',
        correlationId,
      });
      return;
    }

    if (!orderId || !amountCents || amountCents <= 0 || !idempotencyKey) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_REQUEST',
        error: 'orderId, positive amountCents, and idempotencyKey are required.',
        correlationId,
      });
      return;
    }

    // Idempotent replay check (only replays completed terminal outcomes)
    const existing = processedPayments.get(idempotencyKey);
    if (existing) {
      pushLog('INFO', 'Idempotent payment replay returned', {
        orderId,
        idempotencyKey,
        paymentId: existing.paymentId,
        correlationId,
      });
      res.status(existing.status === 'SUCCEEDED' ? 200 : 402).json({
        ok: existing.status === 'SUCCEEDED',
        replayed: true,
        ...existing,
      });
      return;
    }

    const cfgCheck = isConfigValid();
    if (state.scenario === 'bad_config' || !cfgCheck.valid) {
      const msg = cfgCheck.reason || 'Payment gateway configuration is invalid.';
      pushLog('ERROR', msg, { orderId, correlationId, errorCode: 'PAYMENT_CONFIG_ERROR' });
      void emitIncidentToOnCallMind({
        fingerprint: 'payment-service:PAYMENT_CONFIG_ERROR',
        service: 'payment-service',
        severity: 'P1',
        errorCode: 'PAYMENT_CONFIG_ERROR',
        errorMessage: msg,
        logs: state.recentLogs.slice(-8),
        correlationId,
        healthStatus: 'degraded',
        environmentConfig: getSafeConfig(),
      });
      res.status(500).json({
        ok: false,
        status: 'FAILED',
        errorCode: 'PAYMENT_CONFIG_ERROR',
        error: msg,
        correlationId,
      });
      return;
    }

    if (state.scenario === 'timeout') {
      const delay = Math.max(state.timeoutMs + 1200, 3500);
      pushLog('ERROR', `Payment gateway upstream timeout after ${delay}ms`, {
        orderId,
        correlationId,
        errorCode: 'PAYMENT_GATEWAY_TIMEOUT',
      });
      await new Promise((r) => setTimeout(r, delay));
      void emitIncidentToOnCallMind({
        fingerprint: 'payment-service:PAYMENT_GATEWAY_TIMEOUT',
        service: 'payment-service',
        severity: 'P1',
        errorCode: 'PAYMENT_GATEWAY_TIMEOUT',
        errorMessage: `Payment gateway request timed out after ${delay}ms (threshold ${state.timeoutMs}ms).`,
        logs: state.recentLogs.slice(-8),
        correlationId,
        healthStatus: 'degraded',
        environmentConfig: getSafeConfig(),
      });
      res.status(504).json({
        ok: false,
        status: 'TIMEOUT',
        errorCode: 'PAYMENT_GATEWAY_TIMEOUT',
        error: `Gateway timed out after ${delay}ms`,
        correlationId,
      });
      return;
    }

    if (state.scenario === 'unavailable') {
      const msg = 'Payment gateway upstream returned 503 Service Unavailable.';
      pushLog('ERROR', msg, { orderId, correlationId, errorCode: 'PAYMENT_SERVICE_UNAVAILABLE' });
      void emitIncidentToOnCallMind({
        fingerprint: 'payment-service:PAYMENT_SERVICE_UNAVAILABLE',
        service: 'payment-service',
        severity: 'P1',
        errorCode: 'PAYMENT_SERVICE_UNAVAILABLE',
        errorMessage: msg,
        logs: state.recentLogs.slice(-8),
        correlationId,
        healthStatus: 'down',
        environmentConfig: getSafeConfig(),
      });
      res.status(503).json({
        ok: false,
        status: 'FAILED',
        errorCode: 'PAYMENT_SERVICE_UNAVAILABLE',
        error: msg,
        correlationId,
      });
      return;
    }

    if (state.scenario === 'db_failure') {
      const msg = `Payment ledger DB connection pool exhausted (${state.maxPoolSize}/${state.maxPoolSize} active, ECONNREFUSED).`;
      pushLog('ERROR', msg, { orderId, correlationId, errorCode: 'PAYMENT_DB_CONNECTION_FAILURE' });
      void emitIncidentToOnCallMind({
        fingerprint: 'payment-service:PAYMENT_DB_CONNECTION_FAILURE',
        service: 'payment-service',
        severity: 'P1',
        errorCode: 'PAYMENT_DB_CONNECTION_FAILURE',
        errorMessage: msg,
        logs: state.recentLogs.slice(-8),
        correlationId,
        healthStatus: 'down',
        environmentConfig: getSafeConfig(),
      });
      res.status(500).json({
        ok: false,
        status: 'FAILED',
        errorCode: 'PAYMENT_DB_CONNECTION_FAILURE',
        error: msg,
        correlationId,
      });
      return;
    }

    if (state.scenario === 'http_500') {
      const msg = 'Unhandled NullPointerException in PaymentSettlementProcessor.authorize().';
      pushLog('ERROR', msg, { orderId, correlationId, errorCode: 'PAYMENT_HTTP_500' });
      void emitIncidentToOnCallMind({
        fingerprint: 'payment-service:PAYMENT_HTTP_500',
        service: 'payment-service',
        severity: 'P1',
        errorCode: 'PAYMENT_HTTP_500',
        errorMessage: msg,
        logs: state.recentLogs.slice(-8),
        correlationId,
        healthStatus: 'degraded',
        environmentConfig: getSafeConfig(),
      });
      res.status(500).json({
        ok: false,
        status: 'FAILED',
        errorCode: 'PAYMENT_HTTP_500',
        error: msg,
        correlationId,
      });
      return;
    }

    if (state.scenario === 'declined') {
      const paymentId = `pay_${crypto.randomUUID().slice(0, 10)}`;
      const declined = {
        paymentId,
        status: 'DECLINED' as const,
        amountCents,
        currency,
        correlationId,
      };
      processedPayments.set(idempotencyKey, declined);
      pushLog('WARN', 'Simulated payment declined by issuer', { orderId, paymentId, correlationId });
      res.status(402).json({
        ok: false,
        errorCode: 'PAYMENT_DECLINED',
        error: 'Simulated payment declined (insufficient funds / issuer decline).',
        ...declined,
      });
      return;
    }

    const paymentId = `pay_${crypto.randomUUID().slice(0, 10)}`;
    const succeeded = {
      paymentId,
      status: 'SUCCEEDED' as const,
      amountCents,
      currency,
      correlationId,
    };
    processedPayments.set(idempotencyKey, succeeded);
    pushLog('INFO', 'Payment succeeded', { orderId, paymentId, amountCents, correlationId });
    res.json({ ok: true, ...succeeded });
  });

  return app;
}

const isMain = process.argv[1]?.endsWith('payment-service\\index.ts') ||
  process.argv[1]?.endsWith('payment-service/index.ts');

if (isMain) {
  const port = Number(process.env.PAYMENT_SERVICE_PORT) || 4002;
  const app = createPaymentApp();
  app.listen(port, () => {
    structuredLog('payment-service', 'INFO', `Payment service listening on http://localhost:${port}`);
  });
}
