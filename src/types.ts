export interface HealthStatus {
  ok: boolean;
  hindsightMode: 'live-hindsight' | 'simulation';
  hindsightBaseUrl: string;
  hindsightBankId: string;
  hasHindsightKey: boolean;
  hasGroqKey: boolean;
  groqModel: string;
}

export interface IncidentPreset {
  id: string;
  title: string;
  service: string;
  severity: 'P1' | 'P2' | 'P3';
  engineer: string;
  alertText: string;
  description: string;
}

export interface RecallMemoryItem {
  id: string;
  text: string;
  type?: string;
  context?: string;
  occurredStart?: string;
  score?: number;
}

export interface HindsightTrace {
  mode: 'live-hindsight' | 'simulation';
  bankId: string;
  recallLatencyMs: number;
  reflectLatencyMs: number;
  recalledMemories: RecallMemoryItem[];
  reflectionText: string;
}

export interface RankedRunbook {
  id: string;
  title: string;
  status: 'recommended' | 'caution' | 'avoid';
  historicalNote: string;
  commands: string[];
}

export interface TriageResult {
  summary: string;
  probableRootCause: string;
  confidence: 'High' | 'Medium' | 'Low';
  estimatedMttr: string;
  matchedIncidents: string[];
  rankedRunbooks: RankedRunbook[];
  preferencesApplied: string[];
  immediateActions: string[];
}

export interface TriageResponse {
  withMemory: TriageResult;
  withoutMemory?: TriageResult;
  hindsightTrace: HindsightTrace;
  llmMode: 'live-groq' | 'simulation';
  modelUsed: string;
}

export interface MemoryItem {
  id: string;
  text: string;
  type?: string;
  context?: string;
  date?: string;
}

export interface StructuredDiagnosis {
  likelyRootCause: string;
  confirmedFacts: string[];
  hypotheses: string[];
  supportingEvidence: string[];
  confidence: 'High' | 'Medium' | 'Low';
  uncertaintyNotes: string;
  proposedRemediation: {
    action: string;
    targetService: string;
    title: string;
    rationale: string;
    risks: string[];
    verificationSteps: string[];
  };
  diagnosisLatencyMs: number;
}

export interface LiveIncidentRecord {
  incidentId: string;
  fingerprint: string;
  timestamp: string;
  lastSeenAt: string;
  occurrenceCount: number;
  service: string;
  severity: 'P1' | 'P2' | 'P3';
  errorCode: string;
  errorMessage: string;
  logs: string[];
  correlationId: string;
  healthStatus: 'healthy' | 'degraded' | 'down';
  status: 'AWAITING_APPROVAL' | 'REJECTED' | 'REMEDIATED_UNVERIFIED' | 'RESOLVED_VERIFIED';
  hindsightTrace: HindsightTrace;
  diagnosisWithMemory: StructuredDiagnosis;
  diagnosisStateless: StructuredDiagnosis;
  approval?: {
    decision: 'APPROVED' | 'REJECTED';
    actor: string;
    decidedAt: string;
    executedAction?: string;
    executionOk?: boolean;
  };
  verification?: {
    verifiedAt: string;
    paymentHealthOk: boolean;
    orderHealthOk: boolean;
    testPaymentOk: boolean;
    details: string;
  };
  retainedInHindsight: boolean;
  retainedSummary?: string;
}
