export interface RuntimeConfig {
  hindsightBaseUrl: string;
  hindsightApiKey: string;
  hindsightBankId: string;
  groqApiKey: string;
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

export interface ResolveIncidentPayload {
  incidentId?: string;
  service: string;
  symptom: string;
  rootCause: string;
  winningRunbook: string;
  failedRunbook?: string;
  resolutionSteps: string;
  mttrMinutes: number;
  engineer: string;
  engineerPreferenceNote?: string;
}

export type AllowlistedRemediationAction =
  | 'restore_good_config'
  | 'disable_failure_scenario'
  | 'reset_connection_pool'
  | 'restart_service'
  | 'restore_db_pool';

export interface ProposedRemediation {
  action: AllowlistedRemediationAction;
  targetService: 'payment-service' | 'order-service';
  title: string;
  rationale: string;
  risks: string[];
  verificationSteps: string[];
}

export interface StructuredDiagnosis {
  likelyRootCause: string;
  confirmedFacts: string[];
  hypotheses: string[];
  supportingEvidence: string[];
  confidence: 'High' | 'Medium' | 'Low';
  uncertaintyNotes: string;
  proposedRemediation: ProposedRemediation;
  diagnosisLatencyMs: number;
}

export type LiveIncidentStatus =
  | 'AWAITING_APPROVAL'
  | 'REJECTED'
  | 'REMEDIATED_UNVERIFIED'
  | 'RESOLVED_VERIFIED';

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
  environmentConfig: Record<string, string | number | boolean>;
  status: LiveIncidentStatus;
  hindsightTrace: HindsightTrace;
  diagnosisWithMemory: StructuredDiagnosis;
  diagnosisStateless: StructuredDiagnosis;
  approval?: {
    decision: 'APPROVED' | 'REJECTED';
    actor: string;
    decidedAt: string;
    notes?: string;
    executedAction?: AllowlistedRemediationAction;
    executionOk?: boolean;
    executionOutput?: string;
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
