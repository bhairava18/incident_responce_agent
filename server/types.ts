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
