export interface EmittedIncidentPayload {
  incidentId: string;
  fingerprint: string;
  timestamp: string;
  service: string;
  severity: 'P1' | 'P2' | 'P3';
  errorCode: string;
  errorMessage: string;
  logs: string[];
  correlationId: string;
  healthStatus: 'healthy' | 'degraded' | 'down';
  environmentConfig: Record<string, string | number | boolean>;
}

export function structuredLog(
  service: string,
  level: 'INFO' | 'WARN' | 'ERROR',
  message: string,
  meta: Record<string, unknown> = {}
): string {
  const entry = JSON.stringify({
    ts: new Date().toISOString(),
    service,
    level,
    message,
    ...meta,
  });
  if (level === 'ERROR') {
    console.error(entry);
  } else {
    console.log(entry);
  }
  return entry;
}

export async function emitIncidentToOnCallMind(
  payload: Omit<EmittedIncidentPayload, 'incidentId' | 'timestamp'>
): Promise<{ sent: boolean; deduplicated?: boolean; incidentId?: string }> {
  const webhookUrl =
    process.env.ONCALLMIND_WEBHOOK_URL || 'http://localhost:3001/api/incidents/ingest';
  const fullPayload: EmittedIncidentPayload = {
    ...payload,
    incidentId: `INC-${Date.now().toString().slice(-6)}`,
    timestamp: new Date().toISOString(),
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fullPayload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { sent: false };
    }
    const json = (await res.json()) as { deduplicated?: boolean; incident?: { incidentId: string } };
    return {
      sent: true,
      deduplicated: json.deduplicated,
      incidentId: json.incident?.incidentId ?? fullPayload.incidentId,
    };
  } catch {
    return { sent: false };
  }
}
