import { HindsightClient } from '@vectorize-io/hindsight-client';
import { HISTORICAL_INCIDENT_SEEDS, type HistoricalMemorySeed } from './seedData';
import type {
  HindsightTrace,
  LiveIncidentRecord,
  RecallMemoryItem,
  ResolveIncidentPayload,
  RuntimeConfig,
} from './types';

interface SimulatedMemory {
  id: string;
  content: string;
  context: string;
  timestamp: string;
  tags: string[];
  metadata: Record<string, string>;
}

const simulatedStore: SimulatedMemory[] = [];

function isLiveHindsightConfigured(config: RuntimeConfig): boolean {
  const key = config.hindsightApiKey.trim();
  const isLocal =
    config.hindsightBaseUrl.includes('localhost') ||
    config.hindsightBaseUrl.includes('127.0.0.1');
  if (isLocal) return true;
  return Boolean(key && !key.includes('your_hindsight_api_key'));
}

function createClient(config: RuntimeConfig): HindsightClient {
  return new HindsightClient({
    baseUrl: config.hindsightBaseUrl.trim() || 'https://api.hindsight.ai',
    ...(config.hindsightApiKey.trim() &&
    !config.hindsightApiKey.includes('your_hindsight_api_key')
      ? { apiKey: config.hindsightApiKey.trim() }
      : {}),
  });
}

function scoreSimulatedMemory(query: string, mem: SimulatedMemory): number {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9_:-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);
  const haystack = `${mem.content} ${mem.tags.join(' ')} ${Object.values(mem.metadata).join(' ')}`.toLowerCase();

  let hits = 0;
  for (const token of tokens) {
    if (haystack.includes(token)) hits += 1;
  }
  return tokens.length === 0 ? 0 : hits / Math.sqrt(tokens.length);
}

export class HindsightMemoryService {
  private bankInitialized = new Set<string>();

  isLive(config: RuntimeConfig): boolean {
    return isLiveHindsightConfigured(config);
  }

  async ensureBank(config: RuntimeConfig): Promise<void> {
    if (!this.isLive(config)) return;
    const key = `${config.hindsightBaseUrl}::${config.hindsightBankId}`;
    if (this.bankInitialized.has(key)) return;

    const client = createClient(config);
    try {
      await client.createBank(config.hindsightBankId, {
        name: 'OnCallMind SRE Memory Bank',
        reflectMission:
          'You are an expert SRE incident memory system. Prioritize exact past root causes, runbook success/failure history (explicitly warn against runbooks that previously failed), MTTR metrics, and on-call engineer preferences.',
      });
    } catch {
      // Bank may already exist or cloud plan auto-creates on retain; safe to continue.
    }
    this.bankInitialized.add(key);
  }

  async seedHistory(config: RuntimeConfig): Promise<{
    mode: 'live-hindsight' | 'simulation';
    seededCount: number;
  }> {
    if (!this.isLive(config)) {
      for (const seed of HISTORICAL_INCIDENT_SEEDS) {
        if (!simulatedStore.some((m) => m.id === seed.id)) {
          simulatedStore.push({
            id: seed.id,
            content: seed.content,
            context: seed.context,
            timestamp: seed.timestamp,
            tags: seed.tags,
            metadata: seed.metadata,
          });
        }
      }
      return { mode: 'simulation', seededCount: HISTORICAL_INCIDENT_SEEDS.length };
    }

    await this.ensureBank(config);
    const client = createClient(config);

    await client.retainBatch(
      config.hindsightBankId,
      HISTORICAL_INCIDENT_SEEDS.map((seed: HistoricalMemorySeed) => ({
        content: seed.content,
        timestamp: seed.timestamp,
        context: seed.context,
        document_id: seed.id,
        tags: seed.tags,
        metadata: seed.metadata,
      }))
    );

    return { mode: 'live-hindsight', seededCount: HISTORICAL_INCIDENT_SEEDS.length };
  }

  async recallAndReflect(
    config: RuntimeConfig,
    alertText: string,
    service: string,
    engineer: string
  ): Promise<HindsightTrace> {
    const query = `Incident on ${service} for on-call engineer ${engineer}: ${alertText}`;

    if (!this.isLive(config)) {
      const t0 = Date.now();
      const ranked = simulatedStore
        .map((mem) => ({ mem, score: scoreSimulatedMemory(query, mem) }))
        .filter((item) => item.score > 0.15)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      const recalledMemories: RecallMemoryItem[] = ranked.map(({ mem, score }) => ({
        id: mem.id,
        text: mem.content,
        type: mem.context === 'team-preferences' ? 'observation' : 'experience',
        context: mem.context,
        occurredStart: mem.timestamp,
        score: Number(score.toFixed(3)),
      }));

      const recallLatencyMs = Math.max(12, Date.now() - t0);
      const t1 = Date.now();
      const reflectionText =
        recalledMemories.length > 0
          ? `Hindsight synthesized ${recalledMemories.length} relevant memory unit(s) for ${service}. Key signal: ${recalledMemories[0].text.slice(0, 260)}...`
          : `No prior incidents or runbook outcomes found in memory bank "${config.hindsightBankId}" yet. Seed historical incidents or resolve an incident to build memory.`;
      const reflectLatencyMs = Math.max(18, Date.now() - t1);

      return {
        mode: 'simulation',
        bankId: config.hindsightBankId,
        recallLatencyMs,
        reflectLatencyMs,
        recalledMemories,
        reflectionText,
      };
    }

    await this.ensureBank(config);
    const client = createClient(config);

    const tRecall = Date.now();
    const recallRes = await client.recall(config.hindsightBankId, query, {
      budget: 'mid',
      includeEntities: true,
      maxTokens: 2048,
    });
    const recallLatencyMs = Date.now() - tRecall;

    const recalledMemories: RecallMemoryItem[] = (recallRes.results ?? []).map((r) => ({
      id: r.id,
      text: r.text,
      type: r.type ?? undefined,
      context: r.context ?? undefined,
      occurredStart: r.occurred_start ?? undefined,
    }));

    const tReflect = Date.now();
    const reflectRes = await client.reflect(
      config.hindsightBankId,
      `Given this active alert on ${service}, what past incidents, root causes, winning vs failed runbooks, and engineer preferences for ${engineer} apply?\n\nAlert:\n${alertText}`,
      {
        context: `Active ${service} incident triage for ${engineer}`,
        budget: 'mid',
        includeFacts: true,
      }
    );
    const reflectLatencyMs = Date.now() - tReflect;

    return {
      mode: 'live-hindsight',
      bankId: config.hindsightBankId,
      recallLatencyMs,
      reflectLatencyMs,
      recalledMemories,
      reflectionText: reflectRes.text,
    };
  }

  async retainPostMortem(
    config: RuntimeConfig,
    payload: ResolveIncidentPayload
  ): Promise<{ mode: 'live-hindsight' | 'simulation'; memoryId: string; summary: string }> {
    const incidentId = payload.incidentId?.trim() || `INC-${Math.floor(1200 + Math.random() * 800)}`;
    const nowIso = new Date().toISOString();

    const contentParts = [
      `Incident ${incidentId} on ${payload.service} (resolved in ${payload.mttrMinutes}m by ${payload.engineer}):`,
      `Symptom: ${payload.symptom}.`,
      `Root Cause: ${payload.rootCause}.`,
      payload.failedRunbook
        ? `Failed Runbook: ${payload.failedRunbook} FAILED and should be avoided for this symptom.`
        : '',
      `Winning Runbook: ${payload.winningRunbook} SUCCEEDED. Resolution Steps: ${payload.resolutionSteps}.`,
      payload.engineerPreferenceNote
        ? `Engineer Preference Learned (${payload.engineer}): ${payload.engineerPreferenceNote}.`
        : '',
    ].filter(Boolean);

    const summary = contentParts.join(' ');
    const tags = [`service:${payload.service}`, `engineer:${payload.engineer}`, 'post-mortem'];
    const metadata: Record<string, string> = {
      incident_id: incidentId,
      service: payload.service,
      winning_runbook: payload.winningRunbook,
      mttr_minutes: String(payload.mttrMinutes),
      ...(payload.failedRunbook ? { failed_runbook: payload.failedRunbook } : {}),
    };

    if (!this.isLive(config)) {
      const id = `${incidentId.toLowerCase()}-${Date.now()}`;
      simulatedStore.unshift({
        id,
        content: summary,
        context: 'post-mortem',
        timestamp: nowIso,
        tags,
        metadata,
      });
      return { mode: 'simulation', memoryId: id, summary };
    }

    await this.ensureBank(config);
    const client = createClient(config);
    await client.retain(config.hindsightBankId, summary, {
      timestamp: nowIso,
      context: 'post-mortem',
      documentId: `${incidentId.toLowerCase()}-${Date.now()}`,
      tags,
      metadata,
    });

    return { mode: 'live-hindsight', memoryId: incidentId, summary };
  }

  async retainVerifiedIncident(
    config: RuntimeConfig,
    incident: LiveIncidentRecord
  ): Promise<{ mode: 'live-hindsight' | 'simulation'; summary: string }> {
    if (incident.status !== 'RESOLVED_VERIFIED' || !incident.verification?.testPaymentOk) {
      throw new Error('Refusing to retain unverified incident into Hindsight.');
    }

    const nowIso = new Date().toISOString();
    const summary = [
      `[LIVE VERIFIED INCIDENT] ${incident.incidentId} on ${incident.service} (${incident.severity}):`,
      `Error: ${incident.errorCode} — ${incident.errorMessage}.`,
      `Confirmed Root Cause: ${incident.diagnosisWithMemory.likelyRootCause}.`,
      `Diagnostic Evidence: ${incident.diagnosisWithMemory.supportingEvidence.join('; ')}.`,
      `Approved Remediation: ${incident.approval?.executedAction} (approved by ${incident.approval?.actor}).`,
      `Execution Outcome: ${incident.approval?.executionOk ? 'SUCCEEDED' : 'FAILED'}.`,
      `Recovery Verification: ${incident.verification.details}.`,
      `Lessons Learned: Verified allowlisted action ${incident.approval?.executedAction} resolved ${incident.errorCode} and passed end-to-end test payment.`,
    ].join(' ');

    const tags = [
      'synthetic:false',
      'origin:live-incident',
      'verified:true',
      `service:${incident.service}`,
      `error:${incident.errorCode}`,
    ];
    const metadata: Record<string, string> = {
      is_synthetic: 'false',
      origin: 'live-incident',
      verified: 'true',
      incident_id: incident.incidentId,
      service: incident.service,
      error_code: incident.errorCode,
      approved_action: incident.approval?.executedAction || 'unknown',
      approved_by: incident.approval?.actor || 'unknown',
    };

    if (!this.isLive(config)) {
      simulatedStore.unshift({
        id: `${incident.incidentId.toLowerCase()}-verified-${Date.now()}`,
        content: summary,
        context: 'live-verified-post-mortem',
        timestamp: nowIso,
        tags,
        metadata,
      });
      return { mode: 'simulation', summary };
    }

    await this.ensureBank(config);
    const client = createClient(config);
    await client.retain(config.hindsightBankId, summary, {
      timestamp: nowIso,
      context: 'live-verified-post-mortem',
      documentId: `${incident.incidentId.toLowerCase()}-verified`,
      tags,
      metadata,
    });

    return { mode: 'live-hindsight', summary };
  }

  async listMemories(config: RuntimeConfig): Promise<{
    mode: 'live-hindsight' | 'simulation';
    items: Array<{ id: string; text: string; type?: string; context?: string; date?: string }>;
  }> {
    if (!this.isLive(config)) {
      return {
        mode: 'simulation',
        items: simulatedStore.map((m) => ({
          id: m.id,
          text: m.content,
          type: m.context === 'team-preferences' ? 'observation' : 'experience',
          context: m.context,
          date: m.timestamp,
        })),
      };
    }

    await this.ensureBank(config);
    const client = createClient(config);
    const res = await client.listMemories(config.hindsightBankId, { limit: 30 });
    return {
      mode: 'live-hindsight',
      items: (res.items ?? []).map((item) => ({
        id: item.id,
        text: item.text ?? '',
        type: (item as { fact_type?: string }).fact_type ?? 'memory',
        context: item.context ?? undefined,
        date: item.date,
      })),
    };
  }
}

export const hindsightService = new HindsightMemoryService();
