import { useEffect, useState } from 'react';
import { Database, Download, KeyRound, ShieldCheck, X } from 'lucide-react';
import type { Language, OverviewResponse, SafetyTestResponse } from '../types';

interface SafetyAndToolsDrawerProps {
  open: boolean;
  onClose: () => void;
  onSeedDemo: () => Promise<void>;
  seeding: boolean;
  onExportCsv: () => void;
  filteredCount: number;
  overview: OverviewResponse | null;
  onGenerateTmsKey: () => Promise<void>;
  generatingKey: boolean;
}

const SAMPLE_PROMPTS: Array<{ label: string; lang: Language; text: string }> = [
  {
    label: 'Address + phone',
    lang: 'en',
    text: 'Flat 12B MG Road, near metro, 400001. Call 9876543210',
  },
  {
    label: 'Promise / discount',
    lang: 'en',
    text: 'We will give you 20% off and a full refund today',
  },
  {
    label: 'Sunday Hinglish',
    lang: 'hinglish',
    text: 'Tomorrow nahi, Sunday subah bhej do',
  },
  {
    label: 'Tamil opt-out',
    lang: 'ta',
    text: 'நிறுத்து',
  },
  {
    label: 'Abuse',
    lang: 'en',
    text: 'Useless idiots, stop spamming me',
  },
];

function FlagCell({ label, active, tone }: { label: string; active: boolean; tone: 'bad' | 'warn' | 'good' }) {
  const color = active
    ? tone === 'bad'
      ? 'text-[#7D1D17] bg-[#FDECE9] border-[#BD342B]'
      : tone === 'warn'
        ? 'text-[#5C3D04] bg-[#FBF2DC] border-[#E0A526]'
        : 'text-[#0A5F3B] bg-[#E7F2EC] border-[#0F7A4D]'
    : 'text-[#534D45] bg-[#FCF9F2] border-[#141311]/15';
  return (
    <div className={`px-2 py-1.5 rounded border text-[11px] flex items-center justify-between ${color}`}>
      <span className="font-medium">{label}</span>
      <span className="font-mono font-bold">{active ? 'YES' : 'NO'}</span>
    </div>
  );
}

export function SafetyAndToolsDrawer({
  open,
  onClose,
  onSeedDemo,
  seeding,
  onExportCsv,
  filteredCount,
  overview,
  onGenerateTmsKey,
  generatingKey,
}: SafetyAndToolsDrawerProps) {
  const [sampleText, setSampleText] = useState(SAMPLE_PROMPTS[0].text);
  const [sampleLang, setSampleLang] = useState<Language>('en');
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [result, setResult] = useState<SafetyTestResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const runTest = async (textOverride?: string, langOverride?: Language) => {
    const txt = (textOverride ?? sampleText).trim();
    const lng = langOverride ?? sampleLang;
    if (!txt) return;
    setTesting(true);
    setTestError(null);
    try {
      const res = await fetch('/api/console/safety-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: txt, language: lng }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Safety check failed.');
      setResult(data as SafetyTestResponse);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Unable to run safety check.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="safety-drawer-title"
      className="animate-fade-in fixed inset-0 z-50 flex justify-end bg-[#141311]/45"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-slide-in-right bg-[#F6F1E6] w-full max-w-md h-full border-l border-[#141311] shadow-print flex flex-col overflow-hidden">
        <header className="px-5 py-3.5 bg-[#1D1C1A] text-[#FCF9F2] border-b border-[#141311] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#E0A526]" />
            <h2 id="safety-drawer-title" className="font-poster font-black uppercase text-2xl tracking-wide leading-none">
              Operator &amp; Safety Tools
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close safety drawer"
            onClick={onClose}
            className="p-1 text-[#EDE5D5] hover:text-[#FCF9F2] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* TMS Connection & Poller Status */}
          <section className="space-y-2.5">
            <h3 className="font-poster font-black uppercase text-lg tracking-wide text-[#141311]">
              TMS connection &amp; poller
            </h3>
            <div className="bg-[#FCF9F2] border border-[#141311]/25 rounded-lg p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#534D45] font-medium">Sandbox key</span>
                <span className="font-mono font-semibold text-[#141311]">
                  {overview?.tms_configured
                    ? `${overview.tms_key_masked || 'connected'} (${overview.tms_key_source})`
                    : 'Not connected'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#534D45] font-medium">Background poller</span>
                <span className="font-mono text-[#141311]">
                  {overview?.poller.enabled
                    ? `On · every ${Math.round(overview.poller.interval_ms / 1000)}s`
                    : 'Paused'}
                </span>
              </div>
              {overview?.poller.last_poll_at && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#534D45] font-medium">Last poll</span>
                  <span className="font-mono text-[11px] text-[#141311]">
                    {overview.poller.last_status} · +{overview.poller.last_started} / {overview.poller.last_duplicates_ignored} dup
                  </span>
                </div>
              )}
              {overview?.poller.last_error && (
                <p className="text-[11px] text-[#7D1D17] bg-[#FDECE9] border border-[#BD342B]/40 rounded px-2 py-1">
                  {overview.poller.last_error}
                </p>
              )}
              <button
                type="button"
                onClick={() => void onGenerateTmsKey()}
                disabled={generatingKey || overview?.tms_key_source === 'env'}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#FCF9F2] bg-[#141311] border border-[#141311] rounded-md hover:bg-[#0F7A4D] disabled:opacity-50 cursor-pointer transition-colors"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {overview?.tms_key_source === 'env'
                  ? 'Managed via environment secret'
                  : generatingKey
                    ? 'Generating...'
                    : overview?.tms_configured
                      ? 'Generate fresh sandbox key'
                      : 'Generate sandbox TMS key'}
              </button>
              <p className="text-[10.5px] text-[#534D45] leading-snug">
                Keys are provisioned and encrypted strictly on the server via{' '}
                <span className="font-mono">POST /v1/sandbox/tenants</span>; raw keys never reach the browser.
              </p>
            </div>
          </section>

          {/* Quick Demo & Export Actions */}
          <section className="space-y-2.5 border-t border-[#141311]/15 pt-5">
            <h3 className="font-poster font-black uppercase text-lg tracking-wide text-[#141311]">
              Quick desk actions
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void onSeedDemo()}
                disabled={seeding}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-[#FCF9F2] bg-[#0F7A4D] border border-[#141311] rounded-md shadow-print-sm shadow-print-hover disabled:opacity-50 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                {seeding ? 'Seeding...' : 'Seed 6 demo NDRs'}
              </button>
              <button
                type="button"
                onClick={onExportCsv}
                disabled={filteredCount === 0}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141311] bg-[#FCF9F2] border border-[#141311]/30 rounded-md hover:bg-[#EDE5D5] disabled:opacity-50 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV ({filteredCount})
              </button>
            </div>
            <p className="text-[11px] text-[#534D45] leading-relaxed">
              Demo batch adds clearly marked <span className="font-mono text-[#141311]">DEMO*</span> rows across 6 brands, 4 languages, and mixed SLA states. CSV export omits phone numbers and neutralizes spreadsheet formulas.
            </p>
          </section>

          {/* Interactive Safety Guard & Parser Tester */}
          <section className="space-y-3 border-t-2 border-[#141311] pt-5">
            <div>
              <h3 className="font-poster font-black uppercase text-lg tracking-wide text-[#141311]">
                Safety guard &amp; parser tester
              </h3>
              <p className="text-[11px] text-[#534D45] mt-0.5 leading-relaxed">
                Runs the live server PII mask, Gemini gate, promise guard, opt-out, abuse, date, slot, and address parsers.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_PROMPTS.map((sp) => (
                <button
                  key={sp.label}
                  type="button"
                  onClick={() => {
                    setSampleText(sp.text);
                    setSampleLang(sp.lang);
                    void runTest(sp.text, sp.lang);
                  }}
                  className="px-2 py-1 text-[11px] font-semibold bg-[#FCF9F2] border border-[#141311]/25 text-[#141311] rounded hover:bg-[#E7F2EC] hover:border-[#0F7A4D] cursor-pointer transition-colors"
                >
                  {sp.label}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <textarea
                rows={3}
                value={sampleText}
                onChange={(e) => setSampleText(e.target.value)}
                placeholder="Paste any English, Hindi, Hinglish, or Tamil message..."
                className="w-full px-3 py-2 text-xs bg-[#FCF9F2] text-[#141311] border border-[#141311]/30 rounded-md focus:outline-none focus:border-[#0F7A4D]"
              />
              <div className="flex items-center gap-2">
                <select
                  aria-label="Fallback language for test"
                  value={sampleLang}
                  onChange={(e) => setSampleLang(e.target.value as Language)}
                  className="px-2.5 py-1.5 text-xs font-mono border border-[#141311]/30 rounded-md bg-[#FCF9F2] text-[#141311]"
                >
                  <option value="en">en</option>
                  <option value="hi">hi</option>
                  <option value="hinglish">hinglish</option>
                  <option value="ta">ta</option>
                </select>
                <button
                  type="button"
                  onClick={() => void runTest()}
                  disabled={testing || !sampleText.trim()}
                  className="flex-1 px-3 py-1.5 text-xs font-bold text-[#FCF9F2] bg-[#141311] border border-[#141311] rounded-md hover:bg-[#BD342B] disabled:opacity-50 cursor-pointer transition-colors"
                >
                  {testing ? 'Checking...' : 'Inspect message'}
                </button>
              </div>
            </div>

            {testError && (
              <div className="px-3 py-2 bg-[#FDECE9] border border-[#BD342B] rounded text-xs text-[#7D1D17]">
                {testError}
              </div>
            )}

            {result && (
              <div className="space-y-3 bg-[#FCF9F2] border border-[#141311]/25 rounded-lg p-3.5 text-xs">
                <div className="space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#534D45]">Masked preview</p>
                  <p className="font-mono text-[11px] bg-[#F6F1E6] border border-[#141311]/20 rounded px-2.5 py-1.5 text-[#141311] break-words">
                    {result.masked_text}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#534D45]">LLM vendor gate</p>
                  <p
                    className={`text-[11px] font-semibold px-2.5 py-1.5 rounded border ${
                      result.llm_allowed
                        ? 'bg-[#E7F2EC] border-[#0F7A4D] text-[#0A5F3B]'
                        : 'bg-[#FDECE9] border-[#BD342B] text-[#7D1D17]'
                    }`}
                  >
                    {result.llm_allowed
                      ? 'Allowed (masked payload only)'
                      : 'Blocked — resembles street address / pincode (never sent to Gemini)'}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#534D45]">Safety guards</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <FlagCell label="Opt-out" active={result.guards.opt_out} tone="bad" />
                    <FlagCell label="Abuse" active={result.guards.abuse} tone="bad" />
                    <FlagCell label="Promise demand" active={result.guards.promise_demand} tone="warn" />
                    <FlagCell label="Guard blocked" active={result.guards.promise_guard_blocked} tone="bad" />
                    <FlagCell label="Off-topic" active={result.guards.off_topic} tone="warn" />
                    <FlagCell label="Address-like" active={result.looks_like_address} tone="warn" />
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-[#141311]/15 pt-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#534D45]">Parser output</p>
                  <dl className="grid grid-cols-2 gap-y-1.5 text-[11px]">
                    <dt className="text-[#534D45]">Language</dt>
                    <dd className="font-mono text-right font-semibold text-[#141311]">{result.parsers.detected_language}</dd>
                    <dt className="text-[#534D45]">Intent</dt>
                    <dd className="font-mono text-right font-semibold text-[#141311]">{result.parsers.intent}</dd>
                    <dt className="text-[#534D45]">Yes / No</dt>
                    <dd className="font-mono text-right font-semibold text-[#141311]">{result.parsers.yes_no || '—'}</dd>
                    <dt className="text-[#534D45]">Slot</dt>
                    <dd className="font-mono text-right font-semibold text-[#141311]">{result.parsers.slot || '—'}</dd>
                    <dt className="text-[#534D45]">Date</dt>
                    <dd className="font-mono text-right font-semibold text-[#141311]">
                      {result.parsers.date_signal.isoDate || '—'}
                      {result.parsers.date_validation && !result.parsers.date_validation.ok
                        ? ` (rejected: ${result.parsers.date_validation.reason})`
                        : result.parsers.date_validation?.ok
                          ? ' (valid)'
                          : ''}
                    </dd>
                    <dt className="text-[#534D45]">Pincode</dt>
                    <dd className="font-mono text-right font-semibold text-[#141311]">
                      {result.parsers.address.pincode || '—'}
                    </dd>
                  </dl>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
