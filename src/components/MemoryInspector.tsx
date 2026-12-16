import { BrainCircuit, Database, History, Layers, Zap } from 'lucide-react';
import type { HindsightTrace } from '../types';

interface MemoryInspectorProps {
  trace: HindsightTrace | null;
  lastRetainedSummary: string | null;
}

export function MemoryInspector({ trace, lastRetainedSummary }: MemoryInspectorProps) {
  return (
    <aside className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <BrainCircuit className="h-5 w-5 text-cyan-400" />
          <div>
            <h2 className="text-sm font-semibold text-white">Hindsight Memory Inspector</h2>
            <p className="text-[11px] text-slate-400">Live 3-Verb Cognitive Pipeline</p>
          </div>
        </div>
        {trace && (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
              trace.mode === 'live-hindsight'
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-amber-500/15 text-amber-300'
            }`}
          >
            {trace.mode === 'live-hindsight' ? 'Live Cloud' : 'Simulation'}
          </span>
        )}
      </div>

      {!trace ? (
        <div className="rounded-lg border border-dashed border-slate-800 p-5 text-center text-xs text-slate-400">
          Run an incident triage to inspect Hindsight&apos;s{' '}
          <code className="text-cyan-300">recall()</code>,{' '}
          <code className="text-indigo-300">reflect()</code>, and{' '}
          <code className="text-emerald-300">retain()</code> trace in real time.
        </div>
      ) : (
        <>
          {/* 1. RECALL */}
          <div className="rounded-lg border border-cyan-500/30 bg-slate-950/70 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                <Database className="h-3.5 w-3.5" />
                1. RECALL ({trace.recalledMemories.length} hits)
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                {trace.recallLatencyMs}ms
              </span>
            </div>
            {trace.recalledMemories.length === 0 ? (
              <p className="text-xs text-slate-400">
                No memories recalled yet. Click &quot;Seed Production History&quot; in the header!
              </p>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {trace.recalledMemories.map((mem) => (
                  <div
                    key={mem.id}
                    className="rounded border border-slate-800 bg-slate-900/90 p-2 text-xs"
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-cyan-300">
                        {mem.type || mem.context || 'memory'}
                      </span>
                      {mem.occurredStart && (
                        <span>{new Date(mem.occurredStart).toLocaleDateString()}</span>
                      )}
                    </div>
                    <p className="line-clamp-4 leading-relaxed text-slate-300">{mem.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. REFLECT */}
          <div className="rounded-lg border border-indigo-500/30 bg-slate-950/70 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
                <Layers className="h-3.5 w-3.5" />
                2. REFLECT (Synthesis)
              </span>
              <span className="font-mono text-[11px] text-slate-400">
                {trace.reflectLatencyMs}ms
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">{trace.reflectionText}</p>
          </div>
        </>
      )}

      {/* 3. RETAIN */}
      <div className="rounded-lg border border-emerald-500/30 bg-slate-950/70 p-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <Zap className="h-3.5 w-3.5" />
            3. RETAIN (Learning Loop)
          </span>
          <History className="h-3.5 w-3.5 text-slate-500" />
        </div>
        {lastRetainedSummary ? (
          <p className="text-xs leading-relaxed text-emerald-200">{lastRetainedSummary}</p>
        ) : (
          <p className="text-xs text-slate-400">
            Resolve an incident below to retain its root cause, winning/failed runbook, and
            engineer preference into Hindsight.
          </p>
        )}
      </div>
    </aside>
  );
}
