import { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type { TriageResult } from '../types';

interface TriageCardProps {
  title: string;
  variant: 'hindsight' | 'baseline';
  result: TriageResult;
}

export function TriageCard({ title, variant, result }: TriageCardProps) {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const isHindsight = variant === 'hindsight';

  function copyCommand(cmd: string) {
    navigator.clipboard.writeText(cmd);
    setCopiedCmd(cmd);
    setTimeout(() => setCopiedCmd(null), 1500);
  }

  return (
    <div
      className={`flex flex-col rounded-xl border p-5 ${
        isHindsight
          ? 'border-cyan-500/40 bg-slate-900/90 shadow-lg shadow-cyan-950/30'
          : 'border-slate-800 bg-slate-900/50 opacity-90'
      }`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          {isHindsight ? (
            <Brain className="h-5 w-5 text-cyan-400" />
          ) : (
            <AlertTriangle className="h-5 w-5 text-amber-400" />
          )}
          <h3 className="text-sm font-semibold text-white">{title}</h3>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
              result.confidence === 'High'
                ? 'bg-emerald-500/15 text-emerald-300'
                : result.confidence === 'Medium'
                ? 'bg-amber-500/15 text-amber-300'
                : 'bg-slate-700/60 text-slate-300'
            }`}
          >
            Confidence: {result.confidence}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
            <Clock className="h-3 w-3 text-slate-400" />
            MTTR: {result.estimatedMttr}
          </span>
        </div>
      </div>

      <p className="mb-3 text-sm leading-relaxed text-slate-200">{result.summary}</p>

      <div className="mb-4 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Probable Root Cause
        </div>
        <p className="text-xs leading-relaxed text-slate-300">{result.probableRootCause}</p>
      </div>

      {result.matchedIncidents.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-400">Matched History:</span>
          {result.matchedIncidents.map((inc) => (
            <span
              key={inc}
              className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-xs text-cyan-300"
            >
              {inc}
            </span>
          ))}
        </div>
      )}

      <div className="mb-4 space-y-2.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Ranked Runbooks
        </div>
        {result.rankedRunbooks.map((rb) => {
          const isRec = rb.status === 'recommended';
          const isAvoid = rb.status === 'avoid';
          return (
            <div
              key={rb.id}
              className={`rounded-lg border p-3 ${
                isRec
                  ? 'border-emerald-500/30 bg-emerald-950/20'
                  : isAvoid
                  ? 'border-rose-500/30 bg-rose-950/20'
                  : 'border-slate-800 bg-slate-950/50'
              }`}
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-slate-200">{rb.id}</span>
                  <span className="text-xs font-medium text-white">{rb.title}</span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    isRec
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : isAvoid
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {isRec && <CheckCircle2 className="h-3 w-3" />}
                  {isAvoid && <Ban className="h-3 w-3" />}
                  {isRec ? 'Recommended' : isAvoid ? 'Avoid — Failed Before' : 'Unverified'}
                </span>
              </div>
              <p className="mb-2 text-xs text-slate-400">{rb.historicalNote}</p>
              {rb.commands.length > 0 && (
                <div className="space-y-1">
                  {rb.commands.map((cmd, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 rounded bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-200"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Terminal className="h-3 w-3 shrink-0 text-slate-500" />
                        <span className="truncate">{cmd}</span>
                      </span>
                      {!cmd.startsWith('#') && (
                        <button
                          onClick={() => copyCommand(cmd)}
                          className="shrink-0 text-slate-400 hover:text-cyan-300"
                          title="Copy command"
                        >
                          {copiedCmd === cmd ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {result.preferencesApplied.length > 0 && (
        <div className="mt-auto rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" />
            Learned Preferences Applied
          </div>
          <ul className="space-y-1 text-xs text-slate-300">
            {result.preferencesApplied.map((pref, i) => (
              <li key={i}>• {pref}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
