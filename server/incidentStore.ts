import { hindsightService } from './hindsightService';
import { generateStructuredDiagnosis } from './llmService';
import type {
  AllowlistedRemediationAction,
  LiveIncidentRecord,
  RuntimeConfig,
} from './types';

const ALLOWLISTED_SET = new Set<AllowlistedRemediationAction>([
  'restore_good_config',
  'disable_failure_scenario',
  'reset_connection_pool',
  'restart_service',
  'restore_db_pool',
]);

export interface IngestIncidentInput {
  incidentId?: string;
  fingerprint: string;
  timestamp?: string;
  service: string;
  severity: 'P1' | 'P2' | 'P3';
  errorCode: string;
  errorMessage: string;
  logs?: string[];
  correlationId?: string;
  healthStatus?: 'healthy' | 'degraded' | 'down';
  environmentConfig?: Record<string, string | number | boolean>;
}

const liveIncidents: LiveIncidentRecord[] = [];

function getCommerceUrls() {
  return {
    orderServiceUrl: process.env.ORDER_SERVICE_URL || 'http://localhost:4001',
    paymentServiceUrl: process.env.PAYMENT_SERVICE_URL || 'http://localhost:4002',
  };
}

export function listLiveIncidents(): LiveIncidentRecord[] {
  return liveIncidents;
}

export function getLiveIncident(id: string): LiveIncidentRecord | undefined {
  return liveIncidents.find((inc) => inc.incidentId === id);
}

export function resetLiveIncidentsForTests(): void {
  liveIncidents.length = 0;
}

export async function ingestLiveIncident(
  config: RuntimeConfig,
  input: IngestIncidentInput
): Promise<{ deduplicated: boolean; incident: LiveIncidentRecord }> {
  // Deduplicate active incidents with same fingerprint that are not yet resolved/rejected
  const existing = liveIncidents.find(
    (inc) =>
      inc.fingerprint === input.fingerprint &&
      (inc.status === 'AWAITING_APPROVAL' || inc.status === 'REMEDIATED_UNVERIFIED')
  );

  if (existing) {
    existing.occurrenceCount += 1;
    existing.lastSeenAt = input.timestamp || new Date().toISOString();
    if (input.correlationId) existing.correlationId = input.correlationId;
    if (Array.isArray(input.logs) && input.logs.length > 0) {
      existing.logs = input.logs.slice(-10);
    }
    return { deduplicated: true, incident: existing };
  }

  const incidentId = input.incidentId || `INC-${Date.now().toString().slice(-6)}`;
  const now = input.timestamp || new Date().toISOString();
  const logs = Array.isArray(input.logs) ? input.logs : [];
  const healthStatus = input.healthStatus || 'degraded';
  const envCfg = input.environmentConfig || {};

  const queryText = [
    `Service: ${input.service}`,
    `ErrorCode: ${input.errorCode}`,
    `Message: ${input.errorMessage}`,
    `Config: ${JSON.stringify(envCfg)}`,
    logs.slice(-3).join('\n'),
  ].join('\n');

  const hindsightTrace = await hindsightService.recallAndReflect(
    config,
    queryText,
    input.service,
    'On-Call SRE'
  );

  const [diagnosisWithMemory, diagnosisStateless] = await Promise.all([
    generateStructuredDiagnosis(config, {
      service: input.service,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage,
      logs,
      healthStatus,
      environmentConfig: envCfg,
      trace: hindsightTrace,
    }),
    generateStructuredDiagnosis(config, {
      service: input.service,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage,
      logs,
      healthStatus,
      environmentConfig: envCfg,
    }),
  ]);

  const record: LiveIncidentRecord = {
    incidentId,
    fingerprint: input.fingerprint,
    timestamp: now,
    lastSeenAt: now,
    occurrenceCount: 1,
    service: input.service,
    severity: input.severity || 'P1',
    errorCode: input.errorCode,
    errorMessage: input.errorMessage,
    logs,
    correlationId: input.correlationId || 'n/a',
    healthStatus,
    environmentConfig: envCfg,
    status: 'AWAITING_APPROVAL',
    hindsightTrace,
    diagnosisWithMemory,
    diagnosisStateless,
    retainedInHindsight: false,
  };

  liveIncidents.unshift(record);
  return { deduplicated: false, incident: record };
}

export async function approveAndExecuteRemediation(
  incidentId: string,
  params: {
    approvedBy: string;
    actionOverride?: AllowlistedRemediationAction;
    notes?: string;
  }
): Promise<LiveIncidentRecord> {
  const incident = getLiveIncident(incidentId);
  if (!incident) throw new Error(`Incident not found: ${incidentId}`);
  if (!params.approvedBy?.trim()) throw new Error('Explicit human approver (approvedBy) is required.');

  const action = params.actionOverride || incident.diagnosisWithMemory.proposedRemediation.action;
  if (!ALLOWLISTED_SET.has(action)) {
    throw new Error(`Action "${action}" is not in the allowlisted remediation actions.`);
  }

  const targetService =
    action === 'restore_db_pool'
      ? 'order-service'
      : incident.diagnosisWithMemory.proposedRemediation.targetService;

  const { orderServiceUrl, paymentServiceUrl } = getCommerceUrls();
  const baseUrl = targetService === 'order-service' ? orderServiceUrl : paymentServiceUrl;

  let executionOk = false;
  let executionOutput = '';

  try {
    const res = await fetch(`${baseUrl}/api/admin/remediate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, approvedBy: params.approvedBy.trim() }),
    });
    const text = await res.text();
    executionOk = res.ok;
    executionOutput = text;
  } catch (err) {
    executionOk = false;
    executionOutput = (err as Error).message;
  }

  incident.approval = {
    decision: 'APPROVED',
    actor: params.approvedBy.trim(),
    decidedAt: new Date().toISOString(),
    notes: params.notes,
    executedAction: action,
    executionOk,
    executionOutput,
  };

  // Successful command execution does NOT mark incident resolved until verified!
  incident.status = 'REMEDIATED_UNVERIFIED';
  return incident;
}

export function rejectIncidentRemediation(
  incidentId: string,
  params: { rejectedBy: string; notes?: string }
): LiveIncidentRecord {
  const incident = getLiveIncident(incidentId);
  if (!incident) throw new Error(`Incident not found: ${incidentId}`);
  if (!params.rejectedBy?.trim()) throw new Error('rejectedBy is required.');

  incident.approval = {
    decision: 'REJECTED',
    actor: params.rejectedBy.trim(),
    decidedAt: new Date().toISOString(),
    notes: params.notes,
  };
  incident.status = 'REJECTED';
  return incident;
}

export async function verifyRecoveryAndRetain(
  config: RuntimeConfig,
  incidentId: string
): Promise<LiveIncidentRecord> {
  const incident = getLiveIncident(incidentId);
  if (!incident) throw new Error(`Incident not found: ${incidentId}`);

  const { orderServiceUrl, paymentServiceUrl } = getCommerceUrls();
  let paymentHealthOk = false;
  let orderHealthOk = false;
  let testPaymentOk = false;
  const notes: string[] = [];

  try {
    const pHealth = await fetch(`${paymentServiceUrl}/api/health`);
    const pJson = (await pHealth.json()) as { ok?: boolean; status?: string };
    paymentHealthOk = Boolean(pHealth.ok && pJson.ok);
    notes.push(`payment-service health=${pJson.status || pHealth.status}`);
  } catch (err) {
    notes.push(`payment-service health error: ${(err as Error).message}`);
  }

  try {
    const oHealth = await fetch(`${orderServiceUrl}/api/health`);
    const oJson = (await oHealth.json()) as { ok?: boolean; status?: string };
    orderHealthOk = Boolean(oHealth.ok && oJson.ok);
    notes.push(`order-service health=${oJson.status || oHealth.status}`);
  } catch (err) {
    notes.push(`order-service health error: ${(err as Error).message}`);
  }

  if (paymentHealthOk && orderHealthOk) {
    try {
      const ordRes = await fetch(`${orderServiceUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `verify-${incidentId}-${Date.now()}`,
        },
        body: JSON.stringify({
          customerName: 'Recovery Verification Probe',
          customerEmail: 'sre-probe@oncallmind.local',
          items: [{ productId: 'prod-runbook-notebook', quantity: 1 }],
        }),
      });
      const ordJson = (await ordRes.json()) as { ok?: boolean; order?: { id: string } };
      if (ordRes.ok && ordJson.order?.id) {
        const payRes = await fetch(`${orderServiceUrl}/api/orders/${ordJson.order.id}/pay`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': `verify-pay-${ordJson.order.id}`,
          },
        });
        const payJson = (await payRes.json()) as { ok?: boolean; order?: { status: string } };
        testPaymentOk = Boolean(payRes.ok && payJson.ok && payJson.order?.status === 'PAID');
        notes.push(
          testPaymentOk
            ? `controlled test payment succeeded (order ${ordJson.order.id} PAID)`
            : `controlled test payment failed`
        );
      } else {
        notes.push('failed to create verification order');
      }
    } catch (err) {
      notes.push(`test payment probe error: ${(err as Error).message}`);
    }
  }

  incident.verification = {
    verifiedAt: new Date().toISOString(),
    paymentHealthOk,
    orderHealthOk,
    testPaymentOk,
    details: notes.join(' | '),
  };

  if (paymentHealthOk && orderHealthOk && testPaymentOk) {
    incident.status = 'RESOLVED_VERIFIED';
    const retained = await hindsightService.retainVerifiedIncident(config, incident);
    incident.retainedInHindsight = true;
    incident.retainedSummary = retained.summary;
  }

  return incident;
}
