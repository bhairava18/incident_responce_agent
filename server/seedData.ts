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
    id: 'inc-1042-hikari-pool',
    timestamp: daysAgoIso(21),
    context: 'post-mortem',
    tags: ['service:checkout-service', 'severity:P1', 'runbook:RB-09'],
    metadata: {
      incident_id: 'INC-1042',
      service: 'checkout-service',
      winning_runbook: 'RB-09',
      failed_runbook: 'RB-04',
      mttr_minutes: '4',
    },
    content: [
      'Incident INC-1042 on checkout-service (P1, 21 days ago):',
      'Symptom: HikariPool-1 - Connection is not available, request timed out after 30000ms following v2.14.x deployment.',
      'Root Cause: New order-enrichment query introduced an N+1 SELECT inside a @Transactional boundary, exhausting the 20-connection Postgres pool under burst traffic.',
      'Failed Runbook: RB-04 (Restart checkout-service pods) FAILED — pods immediately re-saturated the DB pool within 45 seconds and caused cascading 504s.',
      'Winning Runbook: RB-09 (Scale pg-read-replica +2 and temporarily bump HIKARI_MAX_POOL_SIZE=40 via ConfigMap, then rollback or hotfix N+1 query). Resolved in 4 minutes.',
    ].join(' '),
  },
  {
    id: 'inc-1089-redis-oom',
    timestamp: daysAgoIso(14),
    context: 'post-mortem',
    tags: ['service:redis-session-cluster', 'severity:P1', 'runbook:RB-14'],
    metadata: {
      incident_id: 'INC-1089',
      service: 'redis-session-cluster',
      winning_runbook: 'RB-14',
      failed_runbook: 'RB-02',
      mttr_minutes: '7',
    },
    content: [
      'Incident INC-1089 on redis-session-cluster (P1, 14 days ago):',
      'Symptom: OOM command not allowed when used memory > maxmemory; auth-gateway returning 500s on /v2/session/validate.',
      'Root Cause: Mobile app v4.8 retry storm created orphaned refresh-token keys without TTL.',
      'Failed Runbook: RB-02 (Failover Redis primary node) FAILED — replica inherited the same full memory state and dropped active user sessions.',
      'Winning Runbook: RB-14 (Run non-blocking SCAN + UNLINK on prefix session:orphan:* and enable volatile-lru eviction temporarily). Resolved in 7 minutes.',
    ].join(' '),
  },
  {
    id: 'inc-1104-kafka-lag',
    timestamp: daysAgoIso(9),
    context: 'post-mortem',
    tags: ['service:payments-api', 'severity:P2', 'runbook:RB-19'],
    metadata: {
      incident_id: 'INC-1104',
      service: 'payments-api',
      winning_runbook: 'RB-19',
      mttr_minutes: '6',
    },
    content: [
      'Incident INC-1104 on payments-api (P2, 9 days ago):',
      'Symptom: Kafka consumer group payments-ledger-cg lag > 180,000 messages; webhook settlement delayed > 15m.',
      'Root Cause: Poison-pill malformed currency payload from partner-eu-bank caused consumer rebalance loop.',
      'Winning Runbook: RB-19 (Pause consumer group, route offset with malformed payload to payments-dlq topic using kafka-consumer-groups --reset-offsets, resume). Resolved in 6 minutes.',
    ].join(' '),
  },
  {
    id: 'inc-1127-cert-rotation',
    timestamp: daysAgoIso(5),
    context: 'post-mortem',
    tags: ['service:auth-gateway', 'severity:P1', 'runbook:RB-22'],
    metadata: {
      incident_id: 'INC-1127',
      service: 'auth-gateway',
      winning_runbook: 'RB-22',
      mttr_minutes: '3',
    },
    content: [
      'Incident INC-1127 on auth-gateway (P1, 5 days ago):',
      'Symptom: x509: certificate signed by unknown authority on internal gRPC calls between auth-gateway and user-profile-svc.',
      'Root Cause: Cert-manager rotated intermediate CA, but envoy-sidecar in user-profile-svc did not reload SDS secret.',
      'Winning Runbook: RB-22 (Trigger rolling restart of user-profile-svc deployment to force Envoy SDS cert reload). Resolved in 3 minutes.',
    ].join(' '),
  },
  {
    id: 'sre-team-preferences',
    timestamp: daysAgoIso(3),
    context: 'team-preferences',
    tags: ['preferences', 'sre-team'],
    metadata: {
      scope: 'sre-preferences',
    },
    content: [
      'SRE Team & On-Call Preferences:',
      '1. On-call engineer Maya Lin strongly prefers copy-pasteable kubectl and CLI one-liners during P1 outages rather than Terraform PRs or multi-step UI instructions.',
      '2. For any payments-api or checkout-service database change, always post an alert in #inc-payments Slack channel before scaling or restarting.',
      '3. Never suggest restarting redis-session-cluster primary without draining or running SCAN+UNLINK first.',
    ].join(' '),
  },
];

export const INCIDENT_PRESETS: IncidentPreset[] = [
  {
    id: 'preset-hikari',
    title: 'Checkout 504s — HikariPool Exhaustion',
    service: 'checkout-service',
    severity: 'P1',
    engineer: 'Maya Lin',
    description: 'Triggers a recurring P1 database pool exhaustion alert similar to INC-1042 from 3 weeks ago.',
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
