import { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  CheckCircle2,
  Database,
  Flame,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { LiveIncidentsPanel } from './components/LiveIncidentsPanel';
import { MemoryInspector } from './components/MemoryInspector';
import { SettingsModal } from './components/SettingsModal';
import { TriageCard } from './components/TriageCard';
import { apiUrl } from './lib/api';
import type {
  HealthStatus,
  HindsightTrace,
  IncidentPreset,
  MemoryItem,
  TriageResponse,
} from './types';

export default function App() {
  const [activeTab, setActiveTab] = useState<'live' | 'manual'>('live');
  const [liveTrace, setLiveTrace] = useState<HindsightTrace | null>(null);
  const [status, setStatus] = useState<HealthStatus | null>(null);
  const [presets, setPresets] = useState<IncidentPreset[]>([]);
  const [service, setService] = useState('checkout-service');
  const [engineer, setEngineer] = useState('Maya Lin');
  const [alertText, setAlertText] = useState('');
  const [compareMode, setCompareMode] = useState(true);

  const [triageLoading, setTriageLoading] = useState(false);
  const [triageData, setTriageData] = useState<TriageResponse | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Post-mortem learning loop state
  const [rootCauseInput, setRootCauseInput] = useState('');
  const [winningRunbook, setWinningRunbook] = useState('');
  const [failedRunbook, setFailedRunbook] = useState('');
  const [resolutionSteps, setResolutionSteps] = useState('');
  const [mttrMinutes, setMttrMinutes] = useState(4);
  const [preferenceNote, setPreferenceNote] = useState('');
  const [resolving, setResolving] = useState(false);
  const [lastRetainedSummary, setLastRetainedSummary] = useState<string | null>(null);

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loadingMemories, setLoadingMemories] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [healthRes, presetsRes] = await Promise.all([
          fetch(apiUrl('/api/health')),
          fetch(apiUrl('/api/presets')),
        ]);
        const healthJson = (await healthRes.json()) as HealthStatus;
        const presetsJson = (await presetsRes.json()) as { presets: IncidentPreset[] };
        setStatus(healthJson);
        setPresets(presetsJson.presets);
        if (presetsJson.presets.length > 0) {
          const first = presetsJson.presets[0];
          setService(first.service);
          setEngineer(first.engineer);
          setAlertText(first.alertText);
        }
      } catch {
        setErrorMsg('Unable to reach backend API on port 3001.');
      }
    })();
  }, []);

  function applyPreset(preset: IncidentPreset) {
    setService(preset.service);
    setEngineer(preset.engineer);
    setAlertText(preset.alertText);
    setTriageData(null);
    setErrorMsg(null);
  }

  async function handleSeedHistory() {
    setSeeding(true);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const res = await fetch(apiUrl('/api/seed'), { method: 'POST' });
      const data = (await res.json()) as {
        ok: boolean;
        seededCount?: number;
        mode?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to seed history');
      setBannerMsg(
        `Retained ${data.seededCount} production incidents, runbook outcomes & SRE preferences into Hindsight (${data.mode}).`
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSeeding(false);
    }
  }

  async function handleTriage(e: React.FormEvent) {
    e.preventDefault();
    if (!alertText.trim()) return;
    setTriageLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(apiUrl('/api/triage'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alertText, service, engineer, compareMode }),
      });
      const data = (await res.json()) as TriageResponse & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Triage failed');
      setTriageData(data);
      // Pre-fill post-mortem fields from triage suggestion for fast demoing
      setRootCauseInput(data.withMemory.probableRootCause);
      const rec = data.withMemory.rankedRunbooks.find((r) => r.status === 'recommended');
      const avoid = data.withMemory.rankedRunbooks.find((r) => r.status === 'avoid');
      setWinningRunbook(rec ? `${rec.id} (${rec.title})` : 'RB-NEW');
      setFailedRunbook(avoid ? `${avoid.id}` : '');
      setResolutionSteps(rec?.commands.join(' && ') || '');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setTriageLoading(false);
    }
  }

  async function handleResolve(e: React.FormEvent) {
    e.preventDefault();
    setResolving(true);
    setErrorMsg(null);
    try {
      const res = await fetch(apiUrl('/api/resolve'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service,
          symptom: alertText.split('\n')[0] || alertText.slice(0, 120),
          rootCause: rootCauseInput,
          winningRunbook,
          failedRunbook: failedRunbook || undefined,
          resolutionSteps,
          mttrMinutes,
          engineer,
          engineerPreferenceNote: preferenceNote || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        summary?: string;
        memoryId?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to retain post-mortem');
      setLastRetainedSummary(data.summary || `Retained ${data.memoryId}`);
      setBannerMsg(
        `Post-mortem retained into Hindsight (${data.memoryId}). Re-run a similar alert to watch the agent recall it immediately!`
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setResolving(false);
    }
  }

  async function openMemoryBank() {
    setMemoriesOpen(true);
    setLoadingMemories(true);
    try {
      const res = await fetch(apiUrl('/api/memories'));
      const data = (await res.json()) as { ok: boolean; items?: MemoryItem[] };
      setMemories(data.items ?? []);
    } catch {
      setMemories([]);
    } finally {
      setLoadingMemories(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 ring-1 ring-cyan-500/40">
              <ShieldAlert className="h-5 w-5 text-cyan-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">OnCallMind</h1>
                <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cyan-300">
                  Hindsight SRE Agent
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Remembers past outages, failed runbooks &amp; post-mortems when every minute counts
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {status && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                  status.hindsightMode === 'live-hindsight'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    status.hindsightMode === 'live-hindsight' ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                {status.hindsightMode === 'live-hindsight'
                  ? 'Hindsight Cloud: Live'
                  : 'Demo Simulation Mode'}
              </span>
            )}

            <button
              onClick={handleSeedHistory}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
            >
              {seeding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Database className="h-3.5 w-3.5" />
              )}
              Seed Production History
            </button>

            <button
              onClick={openMemoryBank}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Brain className="h-3.5 w-3.5 text-indigo-400" />
              Memory Bank
            </button>

            <button
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <KeyRound className="h-3.5 w-3.5 text-slate-400" />
              API Keys
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-12">
        {/* Left/Center Column */}
        <div className="space-y-6 lg:col-span-8">
          {bannerMsg && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                {bannerMsg}
              </span>
              <button onClick={() => setBannerMsg(null)} className="text-emerald-300 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* Mode Tabs */}
          <div className="flex gap-2 border-b border-slate-800 pb-3">
            <button
              onClick={() => setActiveTab('live')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === 'live'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              Live Incidents (Auto-Ingested)
            </button>
            <button
              onClick={() => setActiveTab('manual')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === 'manual'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              Manual Triage &amp; Presets
            </button>
          </div>

          {activeTab === 'live' ? (
            <LiveIncidentsPanel
              onSelectTrace={(trace, retained) => {
                setLiveTrace(trace);
                if (retained) setLastRetainedSummary(retained);
              }}
            />
          ) : (
            <>
              {/* Alert Input Card */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-rose-400" />
                <h2 className="text-sm font-semibold text-white">Incoming Production Alert</h2>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                      service === p.service && alertText === p.alertText
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {p.severity} · {p.title}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleTriage} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">Service</label>
                  <input
                    value={service}
                    onChange={(e) => setService(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">
                    On-Call Engineer
                  </label>
                  <input
                    value={engineer}
                    onChange={(e) => setEngineer(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Alert Payload / Error Logs / Stack Trace
                </label>
                <textarea
                  rows={4}
                  value={alertText}
                  onChange={(e) => setAlertText(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200 focus:border-cyan-500 focus:outline-none"
                  placeholder="Paste PagerDuty alert, Kubernetes events, or stack trace..."
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={compareMode}
                    onChange={(e) => setCompareMode(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-700 bg-slate-950 accent-cyan-500"
                  />
                  Show side-by-side <strong>Without Memory</strong> baseline comparison
                </label>

                <button
                  type="submit"
                  disabled={triageLoading}
                  className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {triageLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  {triageLoading ? 'Recalling & Triaging...' : 'Triage Incident'}
                </button>
              </div>
            </form>
          </section>

          {/* Before vs After Hindsight Comparison */}
          {triageData && (
            <>
              <section
                className={`grid grid-cols-1 gap-4 ${
                  triageData.withoutMemory ? 'xl:grid-cols-2' : ''
                }`}
              >
                <TriageCard
                  title="With Hindsight Memory (OnCallMind)"
                  variant="hindsight"
                  result={triageData.withMemory}
                />
                {triageData.withoutMemory && (
                  <TriageCard
                    title="Without Memory (Stateless LLM)"
                    variant="baseline"
                    result={triageData.withoutMemory}
                  />
                )}
              </section>

              {/* Post-Mortem Learning Loop */}
              <section className="rounded-xl border border-emerald-500/30 bg-slate-900/80 p-5">
                <div className="mb-3 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Resolve &amp; Retain Post-Mortem (Close the Learning Loop)
                  </h2>
                </div>
                <p className="mb-4 text-xs text-slate-400">
                  Record what actually fixed this outage so Hindsight immediately learns for the next
                  on-call shift.
                </p>

                <form onSubmit={handleResolve} className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-400">
                        Winning Runbook
                      </label>
                      <input
                        value={winningRunbook}
                        onChange={(e) => setWinningRunbook(e.target.value)}
                        required
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-400">
                        Failed Runbook (optional)
                      </label>
                      <input
                        value={failedRunbook}
                        onChange={(e) => setFailedRunbook(e.target.value)}
                        placeholder="e.g. RB-04"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-400">
                        MTTR (minutes)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={mttrMinutes}
                        onChange={(e) => setMttrMinutes(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">
                      Confirmed Root Cause
                    </label>
                    <input
                      value={rootCauseInput}
                      onChange={(e) => setRootCauseInput(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-400">
                        Resolution Commands / Steps
                      </label>
                      <input
                        value={resolutionSteps}
                        onChange={(e) => setResolutionSteps(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-400">
                        New Engineer Preference (optional)
                      </label>
                      <input
                        value={preferenceNote}
                        onChange={(e) => setPreferenceNote(e.target.value)}
                        placeholder="e.g. Always verify read-replica lag before scaling"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      disabled={resolving}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {resolving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Activity className="h-3.5 w-3.5" />
                      )}
                      Resolve &amp; Retain into Hindsight
                    </button>
                  </div>
                </form>
              </section>
            </>
          )}
            </>
          )}
        </div>

        {/* Right Sidebar: Hindsight Memory Inspector */}
        <div className="lg:col-span-4">
          <div className="sticky top-20">
            <MemoryInspector
              trace={activeTab === 'live' ? liveTrace : triageData?.hindsightTrace ?? null}
              lastRetainedSummary={lastRetainedSummary}
            />
          </div>
        </div>
      </main>

      <SettingsModal
        open={settingsOpen}
        status={status}
        onClose={() => setSettingsOpen(false)}
        onSaved={(newStatus) => {
          setStatus(newStatus);
          setBannerMsg(
            `Configuration updated (${
              newStatus.hindsightMode === 'live-hindsight' ? 'Hindsight Live' : 'Simulation Mode'
            }).`
          );
        }}
      />

      {/* Memory Bank Explorer Modal */}
      {memoriesOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Brain className="h-5 w-5 text-indigo-400" />
                <h2 className="text-base font-semibold text-white">
                  Hindsight Memory Bank ({status?.hindsightBankId})
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={openMemoryBank}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                  title="Refresh"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setMemoriesOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
              {loadingMemories ? (
                <div className="flex items-center justify-center py-10 text-sm text-slate-400">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading memories...
                </div>
              ) : memories.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  No memories in this bank yet. Click &quot;Seed Production History&quot; to load 5
                  realistic incidents &amp; SRE preferences.
                </div>
              ) : (
                memories.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs"
                  >
                    <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-cyan-300">
                        {m.type || m.context || 'memory'}
                      </span>
                      {m.date && <span>{new Date(m.date).toLocaleString()}</span>}
                    </div>
                    <p className="leading-relaxed text-slate-200">{m.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
