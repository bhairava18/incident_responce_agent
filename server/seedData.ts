import type { IncidentPreset } from './types';

export interface HistoricalMemorySeed {
  id: string;
  timestamp: string;
  context: string;
  tags: string[];
  metadata: Record<string, string>;
  content: string;
}

function daysAgoIso(days: number): string {
  const date = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return date.toISOString();
}

export const HISTORICAL_INCIDENT_SEEDS: HistoricalMemorySeed[] = [
  {
    id: 'syn-inc-1042-hikari-pool',
    timestamp: daysAgoIso(45),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:checkout-service', 'severity:P1', 'runbook:RB-09'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1042',
      service: 'checkout-service',
      winning_runbook: 'RB-09',
      failed_runbook: 'RB-04',
      mttr_minutes: '4',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1042 on checkout-service (P1, 45 days ago): Symptom: HikariPool-1 - Connection is not available, request timed out after 30000ms following v2.14.x deployment. Root Cause: N+1 SELECT inside @Transactional boundary exhausted 20-connection Postgres pool. Failed Runbook: RB-04 (Restart checkout-service pods) FAILED — pods re-saturated DB pool within 45s. Winning Runbook: RB-09 (Scale pg-read-replica +2 and bump HIKARI_MAX_POOL_SIZE=40). Resolved in 4m.',
  },
  {
    id: 'syn-inc-1055-payment-bad-config',
    timestamp: daysAgoIso(38),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:payment-service', 'severity:P1', 'error:PAYMENT_CONFIG_ERROR'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1055',
      service: 'payment-service',
      allowlisted_action: 'restore_good_config',
      failed_action: 'restart_service',
      mttr_minutes: '3',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1055 on payment-service (P1, 38 days ago): Symptom: PAYMENT_CONFIG_ERROR — Invalid PAYMENT_GATEWAY_MODE="legacy-v1-deprecated" or unsupported settlement currency causing 500 errors on /api/payments/charge. Failed Action: restart_service FAILED because bad environment configuration persisted across restarts. Approved Remediation: restore_good_config (restore PAYMENT_GATEWAY_MODE=sandbox-v2, currency=USD, timeoutMs=2500) followed by health check + controlled test payment. Resolved in 3m.',
  },
  {
    id: 'syn-inc-1061-payment-timeout',
    timestamp: daysAgoIso(33),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:payment-service', 'severity:P1', 'error:PAYMENT_GATEWAY_TIMEOUT'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1061',
      service: 'payment-service',
      allowlisted_action: 'disable_failure_scenario',
      mttr_minutes: '5',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1061 on payment-service & order-service (P1, 33 days ago): Symptom: PAYMENT_GATEWAY_TIMEOUT / ORDER_TO_PAYMENT_TIMEOUT — Upstream payment gateway latency exceeded 2500ms threshold, causing order-service 504s while orders stayed PAYMENT_FAILED (never marked PAID). Approved Remediation: disable_failure_scenario or restart_service after clearing upstream latency fault, then verify with controlled test payment. Lesson: Do not blindly run restore_good_config alone if a latency/fault injection or upstream hang is active.',
  },
  {
    id: 'syn-inc-1070-payment-db-pool',
    timestamp: daysAgoIso(29),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:payment-service', 'severity:P1', 'error:PAYMENT_DB_CONNECTION_FAILURE'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1070',
      service: 'payment-service',
      allowlisted_action: 'reset_connection_pool',
      mttr_minutes: '4',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1070 on payment-service (P1, 29 days ago): Symptom: PAYMENT_DB_CONNECTION_FAILURE — Payment ledger DB connection pool exhausted (20/20 active, ECONNREFUSED). Approved Remediation: reset_connection_pool (increase maxPoolSize >= 25 and reset idle connections) and verify /api/health returns healthy.',
  },
  {
    id: 'syn-inc-1078-payment-unavailable',
    timestamp: daysAgoIso(25),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:payment-service', 'severity:P1', 'error:PAYMENT_SERVICE_UNAVAILABLE'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1078',
      service: 'payment-service',
      allowlisted_action: 'restart_service',
      mttr_minutes: '2',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1078 on payment-service (P1, 25 days ago): Symptom: PAYMENT_SERVICE_UNAVAILABLE — HTTP 503 on /api/payments/charge and /api/health returning status down. Approved Remediation: restart_service and verify /api/health returns 200 healthy before re-enabling checkout traffic.',
  },
  {
    id: 'syn-inc-1084-payment-http500',
    timestamp: daysAgoIso(22),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:payment-service', 'severity:P1', 'error:PAYMENT_HTTP_500'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1084',
      service: 'payment-service',
      allowlisted_action: 'restart_service',
      mttr_minutes: '4',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1084 on payment-service (P1, 22 days ago): Symptom: PAYMENT_HTTP_500 — Unhandled NullPointerException in PaymentSettlementProcessor.authorize(). Approved Remediation: restart_service (or disable_failure_scenario if fault state stuck) and verify with a test payment.',
  },
  {
    id: 'syn-inc-1089-redis-oom',
    timestamp: daysAgoIso(19),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:redis-session-cluster', 'severity:P1', 'runbook:RB-14'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1089',
      service: 'redis-session-cluster',
      winning_runbook: 'RB-14',
      failed_runbook: 'RB-02',
      mttr_minutes: '7',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1089 on redis-session-cluster (P1, 19 days ago): Symptom: OOM command not allowed when used memory > maxmemory; auth-gateway returning 500s. Failed Runbook: RB-02 (Failover primary) FAILED. Winning Runbook: RB-14 (Non-blocking SCAN + UNLINK on session:orphan:* + volatile-lru). Resolved in 7m.',
  },
  {
    id: 'syn-inc-1095-db-auth-failure',
    timestamp: daysAgoIso(17),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:order-service', 'severity:P1'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1095',
      service: 'order-service',
      mttr_minutes: '6',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1095 on order-service (P1, 17 days ago): Symptom: Database authentication failure (SQLITE_AUTH / password authentication failed for role order_svc) after secret rotation. Root Cause: Deployment picked up stale DB_PASSWORD before secret sync completed. Remediation: Sync rotated DB secret and execute restart_service.',
  },
  {
    id: 'syn-inc-1104-kafka-lag',
    timestamp: daysAgoIso(15),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:payments-api', 'severity:P2', 'runbook:RB-19'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1104',
      service: 'payments-api',
      winning_runbook: 'RB-19',
      mttr_minutes: '6',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1104 on payments-api (P2, 15 days ago): Symptom: Kafka consumer group payments-ledger-cg lag > 180,000 messages from poison-pill currency payload. Winning Runbook: RB-19 (Pause consumer, skip poison offset to DLQ, resume). Resolved in 6m.',
  },
  {
    id: 'syn-inc-1112-failed-deployment',
    timestamp: daysAgoIso(13),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:order-service', 'severity:P1'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1112',
      service: 'order-service',
      mttr_minutes: '5',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1112 on order-service (P1, 13 days ago): Symptom: Failed deployment v3.4.1 introduced missing PAYMENT_SERVICE_URL env var causing ECONNREFUSED on checkout. Remediation: Roll back / restore_good_config for service URLs and verify /api/health.',
  },
  {
    id: 'syn-inc-1118-dependency-failure',
    timestamp: daysAgoIso(11),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:order-service', 'severity:P1', 'error:PAYMENT_SERVICE_UNREACHABLE'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1118',
      service: 'order-service',
      allowlisted_action: 'restart_service',
      mttr_minutes: '4',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1118 on order-service (P1, 11 days ago): Symptom: PAYMENT_SERVICE_UNREACHABLE — order-service could not reach payment-service during checkout, leaving orders in PAYMENT_FAILED. Remediation: Check payment-service health first; if down, restart_service on payment-service and verify end-to-end test payment.',
  },
  {
    id: 'syn-inc-1127-cert-rotation',
    timestamp: daysAgoIso(9),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:auth-gateway', 'severity:P1', 'runbook:RB-22'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1127',
      service: 'auth-gateway',
      winning_runbook: 'RB-22',
      mttr_minutes: '3',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1127 on auth-gateway (P1, 9 days ago): Symptom: x509 certificate signed by unknown authority after CA rotation. Winning Runbook: RB-22 (Rolling restart of user-profile-svc to reload Envoy SDS cert). Resolved in 3m.',
  },
  {
    id: 'syn-inc-1135-idempotency-collision',
    timestamp: daysAgoIso(7),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:order-service', 'severity:P2'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1135',
      service: 'order-service',
      mttr_minutes: '8',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1135 on order-service (P2, 7 days ago): Symptom: Duplicate payment retries after gateway timeout. Lesson: Always enforce unique (order_id, idempotency_key) and never mark orders PAID when payment-service returns 504/timeout.',
  },
  {
    id: 'syn-inc-1141-currency-misconfig',
    timestamp: daysAgoIso(5),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:payment-service', 'severity:P1'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1141',
      service: 'payment-service',
      allowlisted_action: 'restore_good_config',
      mttr_minutes: '3',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1141 on payment-service (P1, 5 days ago): Symptom: PAYMENT_CONFIG_ERROR due to unsupported PAYMENT_SETTLEMENT_CURRENCY="XXX". Remediation: restore_good_config to reset currency to USD and verify with test payment.',
  },
  {
    id: 'syn-inc-1148-pool-starvation',
    timestamp: daysAgoIso(4),
    context: 'synthetic-post-mortem',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'service:order-service', 'severity:P1'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      incident_id: 'SYN-INC-1148',
      service: 'order-service',
      allowlisted_action: 'restore_db_pool',
      mttr_minutes: '5',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] Incident SYN-INC-1148 on order-service (P1, 4 days ago): Symptom: Connection pool exhaustion under checkout burst traffic. Remediation: restore_db_pool to increase pool headroom and verify /api/health.',
  },
  {
    id: 'syn-sre-team-preferences',
    timestamp: daysAgoIso(3),
    context: 'synthetic-team-preferences',
    tags: ['synthetic:true', 'origin:synthetic-seed', 'preferences', 'sre-team'],
    metadata: {
      is_synthetic: 'true',
      origin: 'synthetic-seed',
      scope: 'sre-preferences',
    },
    content:
      '[SYNTHETIC HISTORICAL EXAMPLE] SRE Team & On-Call Preferences: 1. On-call engineer Maya Lin prefers concise, allowlisted remediation actions and copy-pasteable CLI checks during P1s. 2. Never mark an incident resolved after remediation execution without running /api/health AND a controlled test payment. 3. Always distinguish confirmed facts from hypotheses.',
  },
];

export const INCIDENT_PRESETS: IncidentPreset[] = [
  {
    id: 'preset-hikari',
    title: 'Checkout 504s — HikariPool Exhaustion',
    service: 'checkout-service',
    severity: 'P1',
    engineer: 'Maya Lin',
    description: 'Triggers a recurring P1 database pool exhaustion alert similar to SYN-INC-1042.',
    alertText: [
      '[P1 ALERT] checkout-service-prod-us-east | Error rate 34.2% (HTTP 504)',
      'Deploy: checkout-service:v2.19.0 rolled out 11m ago',
      'Log snippet:',
      '2026-12-16T13:41:09Z ERROR [http-nio-8080-exec-42] c.z.h.pool.HikariPool - HikariPool-1 - Connection is not available, request timed out after 30000ms.',
      'Active connections: 20/20, Pending threads: 148',
    ].join('\n'),
  },
  {
    id: 'preset-redis',
    title: 'Auth Gateway 500s — Redis OOM',
    service: 'redis-session-cluster',
    severity: 'P1',
    engineer: 'Maya Lin',
    description: 'Simulates Redis maxmemory exhaustion impacting session validation.',
    alertText: [
      '[P1 ALERT] redis-session-cluster | Used memory 99.8% (16.0GB/16.0GB)',
      'Upstream impact: auth-gateway /v2/session/validate returning 500 Internal Server Error',
      'Log snippet:',
      'ERR OOM command not allowed when used memory > "maxmemory".',
      'Keyspace spike detected on prefix session:orphan:*',
    ].join('\n'),
  },
  {
    id: 'preset-kafka',
    title: 'Payments Webhook Delay — Kafka Lag',
    service: 'payments-api',
    severity: 'P2',
    engineer: 'Alex Rivera',
    description: 'Simulates consumer group rebalance loop from a poison-pill message.',
    alertText: [
      '[P2 ALERT] payments-api | Kafka consumer lag > 195,000 on payments-ledger-cg',
      'Log snippet:',
      'WARN Consumer group payments-ledger-cg rebalancing repeatedly; DeserializationException at partition 3 offset 8841209 (invalid currency code "EU_X")',
    ].join('\n'),
  },
];
