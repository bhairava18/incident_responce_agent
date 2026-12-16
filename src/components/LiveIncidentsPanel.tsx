import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Brain,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { apiUrl } from '../lib/api';
import type { HindsightTrace, LiveIncidentRecord } from '../types';

interface LiveIncidentsPanelProps {
  onSelectTrace: (trace: HindsightTrace, retainedSummary?: string | null) => void;
}

export function LiveIncidentsPanel({ onSelectTrace }: LiveIncidentsPanelProps) {
  const [incidents, setIncidents] = useState<LiveIncidentRecord[]>([]);
  const [approver, setApprover] = useState('Maya Lin');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function fetchIncidents() {
    try {
      const res = await fetch(apiUrl('/api/incidents'));
      const data = (await res.json()) as { incidents?: LiveIncidentRecord[] };
      const list = data.incidents ?? [];
      setIncidents(list);
      if (list.length > 0) {
        onSelectTrace(list[0].hindsightTrace, list[0].retainedSummary ?? null);
      }
    } catch {
      // ignore transient polling error
    }
  }

  useEffect(() => {
    void fetchIncidents();
    const timer = setInterval(() => void fetchIncidents(), 3000);
    return () => clearInterval(timer);
  }, []);

  async function handleApprove(inc: LiveIncidentRecord) {
    setBusyId(inc.incidentId);
    setError(null);
    try {
      const res = await fetch(apiUrl(`/api/incidents/${inc.incidentId}/approve`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approvedBy: approver }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Approval failed');
      await fetchIncidents();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(inc: LiveIncidentRecord) {
    setBusyId(inc.incidentId);
    setError(null);
    try {
      await fetch(apiUrl(`/api/incidents/${inc.incidentId}/reject`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rejectedBy: approver, notes: 'Rejected by operator' }),
      });
      await fetchIncidents();
    } finally {
      setBusyId(null);
    }
  }

  async function handleVerify(inc: LiveIncidentRecord) {
    setBusyId(inc.incidentId);
    setError(null);
    try {
      const res = await fetch(apiUrl(`/api/incidents/${inc.incidentId}/verify`), { method: 'POST' });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Verification failed');
      await fetchIncidents();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Live Auto-Ingested Incidents (from E-Commerce Demo)
          </h2>
          <p className="text-xs text-slate-400">
            Webhooks arrive automatically on payment/order failures with deduplication &amp; human-approved remediation.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={approver}
            onChange={(e) => setApprover(e.target.value)}
            placeholder="Approver Name"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
          />
          <button
            onClick={fetchIncidents}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {incidents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
          No live webhook incidents received yet. Trigger a failure scenario in{' '}
          <strong>demo-commerce</strong> (e.g., Bad Payment Config or Payment Timeout) and place an
          order to watch OnCallMind receive it automatically!
        </div>
      ) : (
        incidents.map((inc) => (
          <div
            key={inc.incidentId}
            onClick={() => onSelectTrace(inc.hindsightTrace, inc.retainedSummary ?? null)}
            className="cursor-pointer space-y-4 rounded-xl border border-slate-800 bg-slate-900/90 p-5 hover:border-slate-700"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <AlertOctagon className="h-5 w-5 text-rose-400" />
                <span className="font-mono text-sm font-bold text-white">{inc.incidentId}</span>
                <span className="rounded bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-300">
                  {inc.severity} · {inc.service}
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
                  {inc.errorCode}
                </span>
                {inc.occurrenceCount > 1 && (
                  <span className="rounded bg-amber-500/15 px-2 py-0.5 text-xs text-amber-300">
                    Deduplicated ×{inc.occurrenceCount}
                  </span>
                )}
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  inc.status === 'RESOLVED_VERIFIED'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : inc.status === 'REMEDIATED_UNVERIFIED'
                    ? 'bg-amber-500/20 text-amber-300'
                    : inc.status === 'REJECTED'
                    ? 'bg-rose-500/20 text-rose-300'
                    : 'bg-cyan-500/20 text-cyan-300'
                }`}
              >
                {inc.status}
              </span>
            </div>

            <p className="text-xs text-slate-300">{inc.errorMessage}</p>

            {/* Hindsight vs Stateless Comparison */}
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              <div className="rounded-lg border border-cyan-500/30 bg-slate-950/80 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                    <Brain className="h-4 w-4" />
                    Hindsight Diagnosis ({inc.diagnosisWithMemory.confidence})
                  </span>
                  <span className="font-mono text-[11px] text-cyan-400">
                    Action: {inc.diagnosisWithMemory.proposedRemediation.action}
                  </span>
                </div>
                <p className="mb-2 text-xs text-slate-200">{inc.diagnosisWithMemory.likelyRootCause}</p>
                <div className="text-[11px] text-slate-400">
                  <strong>Confirmed Facts:</strong> {inc.diagnosisWithMemory.confirmedFacts.join(' · ')}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3.5 opacity-85">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-amber-300">
                    Stateless Baseline ({inc.diagnosisStateless.confidence})
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    Action: {inc.diagnosisStateless.proposedRemediation.action}
                  </span>
                </div>
                <p className="mb-2 text-xs text-slate-300">{inc.diagnosisStateless.likelyRootCause}</p>
                <div className="text-[11px] text-slate-500">
                  {inc.diagnosisStateless.uncertaintyNotes}
                </div>
              </div>
            </div>

            {/* Human Approval & Verification Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
              <div className="text-xs text-slate-400">
                {inc.approval ? (
                  <span>
                    {inc.approval.decision} by <strong>{inc.approval.actor}</strong> (
                    {inc.approval.executedAction || 'no action'})
                  </span>
                ) : (
                  <span>
                    Proposed allowlisted action:{' '}
                    <code className="text-cyan-300">
                      {inc.diagnosisWithMemory.proposedRemediation.action}
                    </code>{' '}
                    on <strong>{inc.diagnosisWithMemory.proposedRemediation.targetService}</strong>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {inc.status === 'AWAITING_APPROVAL' && (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleApprove(inc);
                      }}
                      disabled={busyId === inc.incidentId}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {busyId === inc.incidentId ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ThumbsUp className="h-3.5 w-3.5" />
                      )}
                      Approve &amp; Execute
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleReject(inc);
                      }}
                      disabled={busyId === inc.incidentId}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-950/40"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </>
                )}

                {inc.status === 'REMEDIATED_UNVERIFIED' && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleVerify(inc);
                    }}
                    disabled={busyId === inc.incidentId}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                  >
                    {busyId === inc.incidentId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                    Verify Recovery &amp; Retain to Hindsight
                  </button>
                )}

                {inc.status === 'RESOLVED_VERIFIED' && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Verified &amp; Retained in Hindsight ({inc.verification?.details})
                  </span>
                )}
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
