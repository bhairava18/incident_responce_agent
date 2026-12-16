import Groq from 'groq-sdk';
import type {
  AllowlistedRemediationAction,
  HindsightTrace,
  RuntimeConfig,
  StructuredDiagnosis,
  TriageResult,
} from './types';

const FALLBACK_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3-32b', 'llama-3.3-70b-versatile'];

function isLiveGroqConfigured(config: RuntimeConfig): boolean {
  const key = config.groqApiKey.trim();
  return Boolean(key && !key.includes('your_groq_api_key'));
}

function parseTriageJson(raw: string): TriageResult | null {
  try {
    const cleaned = raw
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as Partial<TriageResult>;
    if (!parsed.summary || !parsed.probableRootCause) return null;
    return {
      summary: parsed.summary,
      probableRootCause: parsed.probableRootCause,
      confidence: parsed.confidence ?? 'Medium',
      estimatedMttr: parsed.estimatedMttr ?? 'Unknown',
      matchedIncidents: Array.isArray(parsed.matchedIncidents) ? parsed.matchedIncidents : [],
      rankedRunbooks: Array.isArray(parsed.rankedRunbooks) ? parsed.rankedRunbooks : [],
      preferencesApplied: Array.isArray(parsed.preferencesApplied) ? parsed.preferencesApplied : [],
      immediateActions: Array.isArray(parsed.immediateActions) ? parsed.immediateActions : [],
    };
  } catch {
    return null;
  }
}

function buildSimulatedTriage(
  alertText: string,
  service: string,
  engineer: string,
  trace?: HindsightTrace
): TriageResult {
  const hasMemories = Boolean(trace && trace.recalledMemories.length > 0);
  const lower = alertText.toLowerCase();

  if (!hasMemories) {
    return {
      summary: `Generic stateless triage for ${service}: no historical incident context or runbook outcomes available.`,
      probableRootCause:
        'Possible resource saturation, recent deployment regression, or downstream dependency timeout. Requires manual log & metrics inspection.',
      confidence: 'Low',
      estimatedMttr: '35–60 min (unverified)',
      matchedIncidents: [],
      rankedRunbooks: [
        {
          id: 'GENERIC-01',
          title: 'Restart affected service pods and inspect logs',
          status: 'caution',
          historicalNote: 'No historical success/failure data available without memory.',
          commands: [
            `kubectl rollout restart deployment/${service} -n prod`,
            `kubectl logs -l app=${service} -n prod --tail=200`,
          ],
        },
        {
          id: 'GENERIC-02',
          title: 'Check CPU/Memory & DB dashboards manually',
          status: 'caution',
          historicalNote: 'Standard generic checklist.',
          commands: [`kubectl top pods -n prod | grep ${service}`],
        },
      ],
      preferencesApplied: [],
      immediateActions: [
        'Check Grafana dashboards for error spike correlation.',
        'Inspect recent Git commits / deployments.',
        'Consider rolling back the latest release if errors persist.',
      ],
    };
  }

  const combinedMemory = trace!.recalledMemories.map((m) => m.text).join('\n');
  const incidentMatches = Array.from(new Set(combinedMemory.match(/INC-\d+/g) ?? []));

  if (lower.includes('hikari') || lower.includes('connection is not available') || service === 'checkout-service') {
    return {
      summary: `Hindsight matched ${incidentMatches.join(', ') || 'prior checkout-service outage'} with identical HikariPool exhaustion after deployment.`,
      probableRootCause:
        'N+1 query regression inside @Transactional boundary saturating the 20-connection Postgres pool (matches INC-1042 from 21 days ago).',
      confidence: 'High',
      estimatedMttr: '~4 min (based on INC-1042)',
      matchedIncidents: incidentMatches.length ? incidentMatches : ['INC-1042'],
      rankedRunbooks: [
        {
          id: 'RB-09',
          title: 'Scale pg-read-replica +2 & bump HIKARI_MAX_POOL_SIZE=40',
          status: 'recommended',
          historicalNote: 'Succeeded in INC-1042 (resolved in 4m).',
          commands: [
            'kubectl scale statefulset/pg-read-replica --replicas=4 -n prod',
            'kubectl set env deployment/checkout-service HIKARI_MAX_POOL_SIZE=40 -n prod',
          ],
        },
        {
          id: 'RB-04',
          title: 'Restart checkout-service pods',
          status: 'avoid',
          historicalNote: 'FAILED in INC-1042 — pods re-saturated DB pool within 45s and caused cascading 504s.',
          commands: ['# DO NOT RUN — previously worsened outage'],
        },
      ],
      preferencesApplied: [
        `Copy-pasteable kubectl one-liners formatted for ${engineer} (no Terraform PRs during P1).`,
        'Reminder: Notify #inc-payments before modifying checkout-service DB settings.',
      ],
      immediateActions: [
        'Post P1 notice in #inc-payments Slack channel.',
        'Execute RB-09 kubectl commands above to relieve pool contention immediately.',
        'Coordinate with release owner to hotfix/rollback N+1 query in v2.19.0.',
      ],
    };
  }

  if (lower.includes('redis') || lower.includes('maxmemory') || service === 'redis-session-cluster') {
    return {
      summary: `Hindsight matched ${incidentMatches.join(', ') || 'INC-1089'} — Redis maxmemory exhaustion from orphaned session keys.`,
      probableRootCause:
        'Client retry storm creating orphaned session:orphan:* keys without TTL (matches INC-1089 from 14 days ago).',
      confidence: 'High',
      estimatedMttr: '~7 min (based on INC-1089)',
      matchedIncidents: incidentMatches.length ? incidentMatches : ['INC-1089'],
      rankedRunbooks: [
        {
          id: 'RB-14',
          title: 'Non-blocking SCAN + UNLINK on session:orphan:* & volatile-lru',
          status: 'recommended',
          historicalNote: 'Succeeded in INC-1089 (resolved in 7m).',
          commands: [
            'redis-cli --scan --pattern "session:orphan:*" | xargs -L 500 redis-cli UNLINK',
            'redis-cli CONFIG SET maxmemory-policy volatile-lru',
          ],
        },
        {
          id: 'RB-02',
          title: 'Failover Redis primary node',
          status: 'avoid',
          historicalNote: 'FAILED in INC-1089 — replica inherited full memory and dropped active sessions.',
          commands: ['# DO NOT RUN — previously caused session drop'],
        },
      ],
      preferencesApplied: [
        `CLI one-liners provided for ${engineer}.`,
        'Safety rule enforced: Never restart redis-session-cluster primary without running SCAN+UNLINK first.',
      ],
      immediateActions: [
        'Run RB-14 SCAN + UNLINK to reclaim memory without blocking Redis.',
        'Switch maxmemory-policy to volatile-lru temporarily.',
      ],
    };
  }

  return {
    summary: `Hindsight recalled ${trace!.recalledMemories.length} relevant memory unit(s) for ${service}.`,
    probableRootCause: trace!.reflectionText,
    confidence: 'High',
    estimatedMttr: '~6 min (historical average)',
    matchedIncidents: incidentMatches,
    rankedRunbooks: [
      {
        id: 'RB-HIST-1',
        title: 'Apply historically verified runbook from recalled post-mortems',
        status: 'recommended',
        historicalNote: trace!.recalledMemories[0]?.text.slice(0, 180) ?? 'Verified in Hindsight memory.',
        commands: [
          `kubectl get pods -l app=${service} -n prod`,
          '# Follow winning runbook steps from recalled incident above',
        ],
      },
    ],
    preferencesApplied: [`Adapted output style for ${engineer} based on stored SRE preferences.`],
    immediateActions: [
      'Execute the recommended runbook steps.',
      'After resolution, click "Resolve & Retain Post-Mortem" to reinforce Hindsight memory.',
    ],
  };
}

export async function generateTriage(
  config: RuntimeConfig,
  params: {
    alertText: string;
    service: string;
    engineer: string;
    trace?: HindsightTrace;
  }
): Promise<{ result: TriageResult; llmMode: 'live-groq' | 'simulation'; modelUsed: string }> {
  const { alertText, service, engineer, trace } = params;

  if (!isLiveGroqConfigured(config)) {
    return {
      result: buildSimulatedTriage(alertText, service, engineer, trace),
      llmMode: 'simulation',
      modelUsed: 'deterministic-demo-engine',
    };
  }

  const groq = new Groq({ apiKey: config.groqApiKey.trim() });
  const modelsToTry = Array.from(
    new Set([config.groqModel.trim() || FALLBACK_MODELS[0], ...FALLBACK_MODELS])
  );

  const memoryBlock = trace
    ? [
        `HINDSIGHT REFLECTION:\n${trace.reflectionText}`,
        `RECALLED MEMORIES (${trace.recalledMemories.length}):`,
        ...trace.recalledMemories.map((m, i) => `[${i + 1}] (${m.type ?? 'memory'}) ${m.text}`),
      ].join('\n\n')
    : 'NO HISTORICAL MEMORY PROVIDED. Respond as a generic stateless SRE assistant without access to past incidents, runbook outcomes, or team preferences.';

  const systemPrompt = `You are OnCallMind, an Incident Response SRE Agent.
Return ONLY valid JSON matching this exact schema (no markdown fences, no extra text):
{
  "summary": "1-2 sentence executive triage summary",
  "probableRootCause": "clear root cause hypothesis",
  "confidence": "High" | "Medium" | "Low",
  "estimatedMttr": "e.g. ~4 min",
  "matchedIncidents": ["INC-1042"],
  "rankedRunbooks": [
    {
      "id": "RB-09",
      "title": "short runbook title",
      "status": "recommended" | "caution" | "avoid",
      "historicalNote": "why recommended or why it previously failed",
      "commands": ["kubectl ..."]
    }
  ],
  "preferencesApplied": ["team or engineer preference applied"],
  "immediateActions": ["step 1", "step 2"]
}`;

  const userPrompt = `Service: ${service}
On-Call Engineer: ${engineer}

ACTIVE ALERT / LOGS:
${alertText}

MEMORY CONTEXT:
${memoryBlock}`;

  for (const model of modelsToTry) {
    try {
      const completion = await groq.chat.completions.create({
        model,
        temperature: 0.2,
        max_tokens: 1200,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });

      const content = completion.choices[0]?.message?.content ?? '';
      const parsed = parseTriageJson(content);
      if (parsed) {
        return { result: parsed, llmMode: 'live-groq', modelUsed: model };
      }
    } catch (err) {
      // Handle model / function-calling errors gracefully by trying next fallback model
      console.warn(`Groq model ${model} failed, trying fallback:`, (err as Error).message);
    }
  }

  return {
    result: buildSimulatedTriage(alertText, service, engineer, trace),
    llmMode: 'simulation',
    modelUsed: 'fallback-after-groq-error',
  };
}

const ALLOWLISTED_ACTIONS: AllowlistedRemediationAction[] = [
  'restore_good_config',
  'disable_failure_scenario',
  'reset_connection_pool',
  'restart_service',
  'restore_db_pool',
];

function inferAllowlistedProposal(
  errorCode: string,
  service: string,
  errorMessage: string,
  trace?: HindsightTrace
): StructuredDiagnosis {
  const t0 = Date.now();
  const hasMemory = Boolean(trace && trace.recalledMemories.length > 0);
  const code = errorCode.toUpperCase();
  const targetService: 'payment-service' | 'order-service' =
    service === 'order-service' ? 'order-service' : 'payment-service';

  if (!hasMemory) {
    // Stateless diagnosis: generic guess without historical context
    return {
      likelyRootCause: `Generic service failure in ${service} (${errorCode}). No historical incident context available.`,
      confirmedFacts: [`${service} reported ${errorCode}: ${errorMessage}`],
      hypotheses: ['Transient service crash or generic environment issue; restarting service may help.'],
      supportingEvidence: [`Current error message: ${errorMessage}`],
      confidence: 'Low',
      uncertaintyNotes: 'No historical post-mortems or past remediation outcomes available without Hindsight.',
      proposedRemediation: {
        action: 'restart_service',
        targetService,
        title: `Generic Restart of ${targetService}`,
        rationale: 'Stateless fallback: restart service when root cause history is unknown.',
        risks: ['May not fix persistent configuration errors (e.g., invalid env vars survive restarts).'],
        verificationSteps: [`Check ${targetService} /api/health`],
      },
      diagnosisLatencyMs: Math.max(8, Date.now() - t0),
    };
  }

  let action: AllowlistedRemediationAction = 'disable_failure_scenario';
  let title = 'Disable active failure scenario & restore safe defaults';
  let rootCause = `Hindsight correlated ${errorCode} with historical incident records.`;
  let risks = ['Brief in-flight request interruption during state reset.'];

  if (code.includes('CONFIG')) {
    action = 'restore_good_config';
    title = 'Restore known-good payment-service configuration';
    rootCause =
      'Invalid payment-service configuration (PAYMENT_GATEWAY_MODE or currency). Historical incident SYN-INC-1055 confirms restart_service fails here because bad config persists.';
    risks = ['Resets gatewayMode, settlementCurrency, timeoutMs, and maxPoolSize to verified defaults.'];
  } else if (code.includes('TIMEOUT')) {
    action = 'disable_failure_scenario';
    title = 'Clear upstream gateway timeout fault & verify latency';
    rootCause =
      'Payment gateway latency exceeded timeout threshold (>2500ms), causing order-service 504s while orders safely stayed PAYMENT_FAILED (SYN-INC-1061).';
    risks = ['Must verify with a controlled test payment after clearing fault to confirm latency normalized.'];
  } else if (code.includes('DB_CONNECTION') || code.includes('POOL')) {
    action = targetService === 'order-service' ? 'restore_db_pool' : 'reset_connection_pool';
    title = 'Reset & expand database connection pool';
    rootCause =
      'Database connection pool exhaustion (SYN-INC-1070 / SYN-INC-1148). Resetting and increasing pool headroom resolves ECONNREFUSED errors.';
    risks = ['Existing idle DB connections will be recycled.'];
  } else if (code.includes('UNAVAILABLE') || code.includes('HTTP_500') || code.includes('UNREACHABLE')) {
    action = 'restart_service';
    title = `Controlled restart of payment-service`;
    rootCause =
      'Payment processor unavailable or crashed with unhandled 500 (SYN-INC-1078 / SYN-INC-1084).';
    risks = ['In-flight checkout requests during restart may need idempotent retry.'];
  }

  return {
    likelyRootCause: rootCause,
    confirmedFacts: [
      `${service} emitted ${errorCode}: ${errorMessage}`,
      `Hindsight recalled ${trace!.recalledMemories.length} relevant historical memory unit(s).`,
    ],
    hypotheses: [
      `Based on recalled history and current logs, ${action} is the highest-confidence remediation.`,
    ],
    supportingEvidence: trace!.recalledMemories.slice(0, 3).map((m) => m.text.slice(0, 180)),
    confidence: 'High',
    uncertaintyNotes: 'Remediation requires human approval and post-action health + test payment verification.',
    proposedRemediation: {
      action,
      targetService:
        action === 'restore_db_pool'
          ? 'order-service'
          : code.includes('PAYMENT') ||
            action === 'restore_good_config' ||
            action === 'disable_failure_scenario' ||
            action === 'reset_connection_pool'
          ? 'payment-service'
          : targetService,
      title,
      rationale: trace!.reflectionText.slice(0, 260),
      risks,
      verificationSteps: [
        'Verify payment-service /api/health returns healthy',
        'Verify order-service /api/health returns healthy',
        'Execute controlled test order + test payment and confirm PAID status',
      ],
    },
    diagnosisLatencyMs: Math.max(12, Date.now() - t0),
  };
}

export async function generateStructuredDiagnosis(
  config: RuntimeConfig,
  params: {
    service: string;
    errorCode: string;
    errorMessage: string;
    logs: string[];
    healthStatus: string;
    environmentConfig: Record<string, string | number | boolean>;
    trace?: HindsightTrace;
  }
): Promise<StructuredDiagnosis> {
  const t0 = Date.now();
  if (!isLiveGroqConfigured(config)) {
    return inferAllowlistedProposal(params.errorCode, params.service, params.errorMessage, params.trace);
  }

  const groq = new Groq({ apiKey: config.groqApiKey.trim() });
  const modelsToTry = Array.from(
    new Set([config.groqModel.trim() || FALLBACK_MODELS[0], ...FALLBACK_MODELS])
  );

  const memoryBlock = params.trace
    ? `HINDSIGHT REFLECTION:\n${params.trace.reflectionText}\n\nRECALLED MEMORIES:\n${params.trace.recalledMemories
        .map((m, i) => `[${i + 1}] ${m.text}`)
        .join('\n')}`
    : 'NO HISTORICAL MEMORY PROVIDED (Stateless mode).';

  const systemPrompt = `You are OnCallMind SRE Diagnosis Engine.
Return ONLY valid JSON (no markdown fences) matching:
{
  "likelyRootCause": "string",
  "confirmedFacts": ["string"],
  "hypotheses": ["string"],
  "supportingEvidence": ["string"],
  "confidence": "High" | "Medium" | "Low",
  "uncertaintyNotes": "string",
  "proposedRemediation": {
    "action": "restore_good_config" | "disable_failure_scenario" | "reset_connection_pool" | "restart_service" | "restore_db_pool",
    "targetService": "payment-service" | "order-service",
    "title": "string",
    "rationale": "string",
    "risks": ["string"],
    "verificationSteps": ["string"]
  }
}
IMPORTANT: "action" MUST be one of the 5 allowlisted actions above. Clearly distinguish confirmedFacts from hypotheses.`;

  const userPrompt = `Service: ${params.service}
Health: ${params.healthStatus}
ErrorCode: ${params.errorCode}
ErrorMessage: ${params.errorMessage}
SafeConfig: ${JSON.stringify(params.environmentConfig)}
Logs:\n${params.logs.join('\n')}

${memoryBlock}`;

  for (const model of modelsToTry) {
    try {
      const completion = await groq.chat.completions.create({
        model,
        temperature: 0.15,
        max_tokens: 900,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      });
      const raw = (completion.choices[0]?.message?.content ?? '')
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(raw) as Partial<StructuredDiagnosis>;
      if (
        parsed.likelyRootCause &&
        parsed.proposedRemediation &&
        ALLOWLISTED_ACTIONS.includes(parsed.proposedRemediation.action)
      ) {
        return {
          likelyRootCause: parsed.likelyRootCause,
          confirmedFacts: Array.isArray(parsed.confirmedFacts) ? parsed.confirmedFacts : [],
          hypotheses: Array.isArray(parsed.hypotheses) ? parsed.hypotheses : [],
          supportingEvidence: Array.isArray(parsed.supportingEvidence) ? parsed.supportingEvidence : [],
          confidence: parsed.confidence ?? 'Medium',
          uncertaintyNotes: parsed.uncertaintyNotes ?? '',
          proposedRemediation: {
            ...parsed.proposedRemediation,
            targetService:
              parsed.proposedRemediation.targetService === 'order-service'
                ? 'order-service'
                : 'payment-service',
          },
          diagnosisLatencyMs: Date.now() - t0,
        };
      }
    } catch {
      // try next model
    }
  }

  return inferAllowlistedProposal(params.errorCode, params.service, params.errorMessage, params.trace);
}
