import { useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { apiUrl } from '../lib/api';
import type { HealthStatus } from '../types';

interface SettingsModalProps {
  open: boolean;
  status: HealthStatus | null;
  onClose: () => void;
  onSaved: (newStatus: HealthStatus) => void;
}

export function SettingsModal({ open, status, onClose, onSaved }: SettingsModalProps) {
  const [hindsightBaseUrl, setHindsightBaseUrl] = useState(
    status?.hindsightBaseUrl || 'https://api.hindsight.ai'
  );
  const [hindsightApiKey, setHindsightApiKey] = useState('');
  const [hindsightBankId, setHindsightBankId] = useState(
    status?.hindsightBankId || 'oncallmind-prod-sre'
  );
  const [groqApiKey, setGroqApiKey] = useState('');
  const [groqModel, setGroqModel] = useState(status?.groqModel || 'openai/gpt-oss-120b');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await fetch(apiUrl('/api/config'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hindsightBaseUrl,
          ...(hindsightApiKey ? { hindsightApiKey } : {}),
          hindsightBankId,
          ...(groqApiKey ? { groqApiKey } : {}),
          groqModel,
        }),
      });
      const data = (await res.json()) as HealthStatus & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to update settings');
      onSaved(data);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-cyan-400" />
            <h2 className="text-lg font-semibold text-white">Hindsight & Groq Configuration</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mb-4 text-xs text-slate-400">
          Connect your live <strong>Hindsight Cloud</strong> account (use promo code{' '}
          <code className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-300">MEMHACK1218</code> for
          $50 free credits) and <strong>Groq API key</strong>. Leave keys blank to run in Demo
          Simulation mode.
        </p>

        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Hindsight Base URL
            </label>
            <input
              value={hindsightBaseUrl}
              onChange={(e) => setHindsightBaseUrl(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
              placeholder="https://api.hindsight.ai"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Hindsight API Key {status?.hasHindsightKey ? '(configured)' : ''}
            </label>
            <input
              type="password"
              value={hindsightApiKey}
              onChange={(e) => setHindsightApiKey(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
              placeholder="hs_..."
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Hindsight Memory Bank ID
            </label>
            <input
              value={hindsightBankId}
              onChange={(e) => setHindsightBankId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
              placeholder="oncallmind-prod-sre"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Groq API Key {status?.hasGroqKey ? '(configured)' : ''}
              </label>
              <input
                type="password"
                value={groqApiKey}
                onChange={(e) => setGroqApiKey(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                placeholder="gsk_..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Groq Model</label>
              <select
                value={groqModel}
                onChange={(e) => setGroqModel(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
              >
                <option value="openai/gpt-oss-120b">openai/gpt-oss-120b</option>
                <option value="qwen/qwen3-32b">qwen/qwen3-32b</option>
                <option value="llama-3.3-70b-versatile">llama-3.3-70b-versatile</option>
              </select>
            </div>
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
