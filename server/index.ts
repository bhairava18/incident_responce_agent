import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hindsightService } from './hindsightService';
import {
  approveAndExecuteRemediation,
  ingestLiveIncident,
  listLiveIncidents,
  rejectIncidentRemediation,
  verifyRecoveryAndRetain,
  type IngestIncidentInput,
} from './incidentStore';
import { generateTriage } from './llmService';
import { INCIDENT_PRESETS } from './seedData';
import type {
  AllowlistedRemediationAction,
  ResolveIncidentPayload,
  RuntimeConfig,
  TriageResponse,
} from './types';

const app = express();
const rawCors = process.env.CORS_ORIGIN?.trim();
const corsOrigins =
  !rawCors || rawCors === '*'
    ? '*'
    : rawCors.split(',').map((s) => s.trim());
app.use(cors({ origin: corsOrigins }));
app.use(express.json({ limit: '1mb' }));

const runtimeConfig: RuntimeConfig = {
  hindsightBaseUrl: process.env.HINDSIGHT_BASE_URL || 'https://api.hindsight.ai',
  hindsightApiKey: process.env.HINDSIGHT_API_KEY || '',
  hindsightBankId: process.env.HINDSIGHT_BANK_ID || 'oncallmind-prod-sre',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
};

function getSafeStatus() {
  return {
    hindsightMode: hindsightService.isLive(runtimeConfig) ? 'live-hindsight' : 'simulation',
    hindsightBaseUrl: runtimeConfig.hindsightBaseUrl,
    hindsightBankId: runtimeConfig.hindsightBankId,
    hasHindsightKey: Boolean(
      runtimeConfig.hindsightApiKey && !runtimeConfig.hindsightApiKey.includes('your_hindsight_api_key')
    ),
    hasGroqKey: Boolean(
      runtimeConfig.groqApiKey && !runtimeConfig.groqApiKey.includes('your_groq_api_key')
    ),
    groqModel: runtimeConfig.groqModel,
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ...getSafeStatus() });
});

app.post('/api/config', (req, res) => {
  const body = req.body as Partial<RuntimeConfig>;
  if (typeof body.hindsightBaseUrl === 'string' && body.hindsightBaseUrl.trim()) {
    runtimeConfig.hindsightBaseUrl = body.hindsightBaseUrl.trim();
  }
  if (typeof body.hindsightApiKey === 'string') {
    runtimeConfig.hindsightApiKey = body.hindsightApiKey.trim();
  }
  if (typeof body.hindsightBankId === 'string' && body.hindsightBankId.trim()) {
    runtimeConfig.hindsightBankId = body.hindsightBankId.trim();
  }
  if (typeof body.groqApiKey === 'string') {
    runtimeConfig.groqApiKey = body.groqApiKey.trim();
  }
  if (typeof body.groqModel === 'string' && body.groqModel.trim()) {
    runtimeConfig.groqModel = body.groqModel.trim();
  }
  res.json({ ok: true, ...getSafeStatus() });
});

app.get('/api/presets', (_req, res) => {
  res.json({ presets: INCIDENT_PRESETS });
});

app.post('/api/seed', async (_req, res) => {
  try {
    const result = await hindsightService.seedHistory(runtimeConfig);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

app.post('/api/triage', async (req, res) => {
  try {
    const {
      alertText,
      service = 'checkout-service',
      engineer = 'Maya Lin',
      compareMode = true,
    } = req.body as {
      alertText?: string;
      service?: string;
      engineer?: string;
      compareMode?: boolean;
    };

    if (!alertText || !alertText.trim()) {
      res.status(400).json({ ok: false, error: 'alertText is required' });
      return;
    }

    const trace = await hindsightService.recallAndReflect(
      runtimeConfig,
      alertText.trim(),
      service.trim(),
      engineer.trim()
    );

    const [withMem, withoutMem] = await Promise.all([
      generateTriage(runtimeConfig, {
        alertText: alertText.trim(),
        service: service.trim(),
        engineer: engineer.trim(),
        trace,
      }),
      compareMode
        ? generateTriage(runtimeConfig, {
            alertText: alertText.trim(),
            service: service.trim(),
            engineer: engineer.trim(),
          })
        : Promise.resolve(null),
    ]);

    const response: TriageResponse = {
      withMemory: withMem.result,
      ...(withoutMem ? { withoutMemory: withoutMem.result } : {}),
      hindsightTrace: trace,
      llmMode: withMem.llmMode,
      modelUsed: withMem.modelUsed,
    };

    res.json(response);
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

app.post('/api/resolve', async (req, res) => {
  try {
    const payload = req.body as ResolveIncidentPayload;
    if (!payload.service || !payload.rootCause || !payload.winningRunbook) {
      res.status(400).json({
        ok: false,
        error: 'service, rootCause, and winningRunbook are required',
      });
      return;
    }
    const retained = await hindsightService.retainPostMortem(runtimeConfig, payload);
    res.json({ ok: true, ...retained });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

app.get('/api/memories', async (_req, res) => {
  try {
    const memories = await hindsightService.listMemories(runtimeConfig);
    res.json({ ok: true, ...memories });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

// Live E-Commerce Webhook Ingestion & Human-Approved Remediation Routes
app.post('/api/incidents/ingest', async (req, res) => {
  try {
    const body = req.body as IngestIncidentInput;
    if (!body.fingerprint || !body.service || !body.errorCode || !body.errorMessage) {
      res.status(400).json({
        ok: false,
        error: 'fingerprint, service, errorCode, and errorMessage are required',
      });
      return;
    }
    const result = await ingestLiveIncident(runtimeConfig, body);
    res.status(result.deduplicated ? 200 : 201).json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

app.get('/api/incidents', (_req, res) => {
  res.json({ ok: true, incidents: listLiveIncidents() });
});

app.post('/api/incidents/:id/approve', async (req, res) => {
  try {
    const { approvedBy, actionOverride, notes } = req.body as {
      approvedBy?: string;
      actionOverride?: AllowlistedRemediationAction;
      notes?: string;
    };
    const incident = await approveAndExecuteRemediation(req.params.id, {
      approvedBy: approvedBy || '',
      actionOverride,
      notes,
    });
    res.json({ ok: true, incident });
  } catch (err) {
    res.status(400).json({ ok: false, error: (err as Error).message });
  }
});

app.post('/api/incidents/:id/reject', (req, res) => {
  try {
    const { rejectedBy, notes } = req.body as { rejectedBy?: string; notes?: string };
    const incident = rejectIncidentRemediation(req.params.id, {
      rejectedBy: rejectedBy || '',
      notes,
    });
    res.json({ ok: true, incident });
  } catch (err) {
    res.status(400).json({ ok: false, error: (err as Error).message });
  }
});

app.post('/api/incidents/:id/verify', async (req, res) => {
  try {
    const incident = await verifyRecoveryAndRetain(runtimeConfig, req.params.id);
    res.json({ ok: true, incident });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

app.get('/api/evaluation', (_req, res) => {
  const incidents = listLiveIncidents();
  const total = incidents.length;
  const verified = incidents.filter((i) => i.status === 'RESOLVED_VERIFIED').length;
  const withHighConf = incidents.filter((i) => i.diagnosisWithMemory.confidence === 'High').length;
  const statelessHighConf = incidents.filter((i) => i.diagnosisStateless.confidence === 'High').length;
  const avgHindsightRecallMs =
    total > 0
      ? Math.round(incidents.reduce((s, i) => s + i.hindsightTrace.recallLatencyMs, 0) / total)
      : 0;
  const avgHindsightDiagMs =
    total > 0
      ? Math.round(
          incidents.reduce((s, i) => s + i.diagnosisWithMemory.diagnosisLatencyMs, 0) / total
        )
      : 0;
  const avgStatelessDiagMs =
    total > 0
      ? Math.round(
          incidents.reduce((s, i) => s + i.diagnosisStateless.diagnosisLatencyMs, 0) / total
        )
      : 0;

  res.json({
    ok: true,
    measuredFromLiveIncidents: total,
    verifiedRecoveries: verified,
    hindsightHighConfidenceCount: withHighConf,
    statelessHighConfidenceCount: statelessHighConf,
    avgHindsightRecallMs,
    avgHindsightDiagMs,
    avgStatelessDiagMs,
    note: 'Metrics computed strictly from actual ingested live incidents in this session.',
  });
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../dist');
app.use(express.static(distPath));

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => {
  console.log(`OnCallMind API listening on http://localhost:${port}`);
});
