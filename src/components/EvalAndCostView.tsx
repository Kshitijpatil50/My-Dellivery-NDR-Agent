import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { calculatePilotEconomics } from '../lib/cost-estimator';
import type { EvalSummaryResponse } from '../types';

function formatInr(val: number): string {
  return `₹${val.toLocaleString('en-IN', { maximumFractionDigits: val < 10 ? 2 : 0 })}`;
}

const LANG_BAR_COLORS = ['bg-[#0F7A4D]', 'bg-[#BD342B]', 'bg-[#0A3566]', 'bg-[#D96228]'];

export function EvalAndCostView() {
  const [data, setData] = useState<EvalSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Interactive cost estimator inputs (seeded from pilot targets & brief)
  const [monthlyVolume, setMonthlyVolume] = useState(10000);
  const [baselineRtoPct, setBaselineRtoPct] = useState(31);
  const [rtoCostInr, setRtoCostInr] = useState(175);
  const [aiReachPct, setAiReachPct] = useState(90);
  const [rescueRatePct, setRescueRatePct] = useState(72);
  const [geminiFallbackPct, setGeminiFallbackPct] = useState(8);
  const [avgLlmCostInr, setAvgLlmCostInr] = useState(0.04);
  const [whatsappMsgCostInr, setWhatsappMsgCostInr] = useState(0.85);
  const [msgsPerConv, setMsgsPerConv] = useState(4);

  const loadSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/console/eval-summary');
      if (!res.ok) throw new Error('Could not load evaluation summary.');
      const json = (await res.json()) as EvalSummaryResponse;
      setData(json);
      if (json.live_llm.avg_cost_per_call_inr > 0) {
        setAvgLlmCostInr(json.live_llm.avg_cost_per_call_inr);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load evaluation summary.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary();
  }, []);

  const economics = calculatePilotEconomics({
    monthlyNdrVolume: monthlyVolume,
    baselineRtoPct,
    rtoCostInr,
    aiReachPct,
    rescueRatePct,
    geminiFallbackPct,
    avgCostPerLlmCallInr: avgLlmCostInr,
    whatsappMsgCostInr,
    messagesPerConversation: msgsPerConv,
  });

  const ev = data?.eval;

  return (
    <div className="max-w-7xl w-full mx-auto px-5 py-6 space-y-6 bg-paper-grain flex-1">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b-[3px] border-[#141311] pb-3">
        <div>
          <h1 className="font-poster font-black uppercase text-4xl sm:text-5xl tracking-tight leading-none text-[#141311]">
            Evaluation Scorecard &amp; Cost Estimator
          </h1>
          <p className="text-xs text-[#534D45] mt-1">
            Offline 300-case deterministic benchmark paired with live LLM usage and pilot unit economics.
          </p>
        </div>
        <button
          type="button"
          onClick={loadSummary}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#141311] bg-[#FCF9F2] border border-[#141311]/30 rounded-md hover:bg-[#EDE5D5] disabled:opacity-50 cursor-pointer transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="px-4 py-2.5 bg-[#FDECE9] border border-[#BD342B] rounded-md text-xs text-[#7D1D17] font-medium">
          {error}
        </div>
      )}

      {/* Eval Scorecard Section */}
      <section className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            {
              label: 'Eval pass rate',
              value: ev ? `${ev.accuracy_pct.toFixed(1)}%` : '—',
              sub: ev ? `${ev.passed} / ${ev.total_samples} cases` : 'Run npm run eval',
              tone: 'text-[#0F7A4D]',
            },
            {
              label: 'Fatal violations',
              value: ev ? String(ev.fatal_violations) : '—',
              sub: 'Bad pincode / unwanted writes',
              tone: ev && ev.fatal_violations === 0 ? 'text-[#0F7A4D]' : 'text-[#BD342B]',
            },
            {
              label: 'Deterministic share',
              value: ev ? `${ev.deterministic_share_pct}%` : '—',
              sub: 'Zero LLM calls in eval suite',
              tone: 'text-[#0A3566]',
            },
            {
              label: 'Live Gemini calls',
              value: data ? String(data.live_llm.calls) : '—',
              sub: data ? `${formatInr(data.live_llm.total_cost_inr)} spent total` : '',
              tone: 'text-[#141311]',
            },
            {
              label: 'Live rescued',
              value: data ? String(data.live_llm.live_rescued) : '—',
              sub: data ? `of ${data.live_llm.live_conversations} active/closed` : '',
              tone: 'text-[#BD342B]',
            },
          ].map((card, idx) => (
            <div
              key={card.label}
              style={{ animationDelay: `${idx * 40}ms` }}
              className="animate-fade-up bg-[#FCF9F2] border border-[#141311]/20 rounded-lg px-4 py-3"
            >
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#534D45]">{card.label}</p>
              <p className={`font-poster font-black text-4xl leading-none tabular-nums mt-1 ${card.tone}`}>
                {card.value}
              </p>
              <p className="text-[11px] text-[#534D45] mt-1">{card.sub}</p>
            </div>
          ))}
        </div>

        {!ev ? (
          <div className="bg-[#FCF9F2] border border-[#141311]/20 rounded-lg p-6 text-xs text-[#534D45]">
            No saved evaluation summary found yet. Run <span className="font-mono text-[#141311]">npm run eval</span> to
            generate <span className="font-mono text-[#141311]">data/eval-summary.json</span> and refresh this view.
          </div>
        ) : (
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="bg-[#FCF9F2] border border-[#141311]/20 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[#141311]/20 pb-2">
                <h2 className="font-poster font-black uppercase text-2xl leading-none tracking-wide text-[#141311]">
                  Accuracy by action
                </h2>
                <span className="text-[11px] font-mono text-[#534D45]">
                  Run {ev.run_date.slice(0, 10)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#534D45] border-b border-[#141311]/15">
                      <th className="py-1.5 font-bold uppercase text-[10px] tracking-wide">Action</th>
                      <th className="py-1.5 font-bold uppercase text-[10px] tracking-wide text-right">Passed</th>
                      <th className="py-1.5 font-bold uppercase text-[10px] tracking-wide text-right">Total</th>
                      <th className="py-1.5 font-bold uppercase text-[10px] tracking-wide text-right">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#141311]/10">
                    {ev.by_action.map((row) => (
                      <tr key={row.action}>
                        <td className="py-1.5 font-mono text-[#141311]">{row.action}</td>
                        <td className="py-1.5 font-mono tabular-nums text-right text-[#141311]">{row.passed}</td>
                        <td className="py-1.5 font-mono tabular-nums text-right text-[#534D45]">{row.total}</td>
                        <td className="py-1.5 font-mono tabular-nums text-right font-bold text-[#0F7A4D]">
                          {row.accuracy_pct.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-[#FCF9F2] border border-[#141311]/20 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[#141311]/20 pb-2">
                <h2 className="font-poster font-black uppercase text-2xl leading-none tracking-wide text-[#141311]">
                  Accuracy by language
                </h2>
                <span className="text-[11px] font-mono text-[#534D45]">
                  Frozen IST {ev.frozen_clock.slice(0, 10)}
                </span>
              </div>
              <div className="space-y-2.5">
                {ev.by_language.map((row, idx) => (
                  <div key={row.language} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-[#141311]">{row.language}</span>
                      <span className="font-mono tabular-nums text-[#534D45]">
                        {row.passed}/{row.total} ·{' '}
                        <span className="font-bold text-[#0F7A4D]">{row.accuracy_pct.toFixed(1)}%</span>
                      </span>
                    </div>
                    <div className="h-2.5 bg-[#EDE5D5] rounded-xs overflow-hidden border border-[#141311]/10">
                      <div
                        className={`h-full ${LANG_BAR_COLORS[idx % LANG_BAR_COLORS.length]} transition-all duration-300`}
                        style={{ width: `${row.accuracy_pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="pt-2 border-t border-[#141311]/15 text-xs text-[#534D45]">
                Failures:{' '}
                {ev.failures.length === 0 ? (
                  <span className="font-bold text-[#0F7A4D]">None (0 failures)</span>
                ) : (
                  <span className="font-bold text-[#BD342B]">{ev.failures.length}</span>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Interactive Cost Estimator */}
      <section className="bg-[#FCF9F2] border border-[#141311]/25 rounded-lg p-5 space-y-5">
        <div className="border-b-2 border-[#141311] pb-3">
          <h2 className="font-poster font-black uppercase text-3xl leading-none tracking-wide text-[#141311]">
            Pilot Unit-Economics &amp; Cost Estimator
          </h2>
          <p className="text-xs text-[#534D45] mt-1">
            Adjust monthly volume and blended fallback assumptions to check against targets (RTO &lt; 24%, cost &lt; ₹10/rescued shipment).
          </p>
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 grid sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="font-semibold text-[#141311]">Monthly NDR volume</span>
                <span className="font-mono tabular-nums font-bold text-[#141311]">{monthlyVolume.toLocaleString('en-IN')}</span>
              </div>
              <input
                type="range"
                min={1000}
                max={100000}
                step={1000}
                value={monthlyVolume}
                onChange={(e) => setMonthlyVolume(Number(e.target.value))}
                className="w-full accent-[#0F7A4D]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="font-semibold text-[#141311]">Baseline RTO rate (%)</span>
                <span className="font-mono tabular-nums font-bold text-[#141311]">{baselineRtoPct}%</span>
              </div>
              <input
                type="range"
                min={15}
                max={45}
                step={1}
                value={baselineRtoPct}
                onChange={(e) => setBaselineRtoPct(Number(e.target.value))}
                className="w-full accent-[#0F7A4D]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="font-semibold text-[#141311]">RTO cost per return (₹)</span>
                <span className="font-mono tabular-nums font-bold text-[#141311]">₹{rtoCostInr}</span>
              </div>
              <input
                type="range"
                min={100}
                max={300}
                step={5}
                value={rtoCostInr}
                onChange={(e) => setRtoCostInr(Number(e.target.value))}
                className="w-full accent-[#0F7A4D]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="font-semibold text-[#141311]">Chat reach rate (%)</span>
                <span className="font-mono tabular-nums font-bold text-[#141311]">{aiReachPct}%</span>
              </div>
              <input
                type="range"
                min={35}
                max={100}
                step={1}
                value={aiReachPct}
                onChange={(e) => setAiReachPct(Number(e.target.value))}
                className="w-full accent-[#0F7A4D]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="font-semibold text-[#141311]">Re-attempt rescue rate (%)</span>
                <span className="font-mono tabular-nums font-bold text-[#141311]">{rescueRatePct}%</span>
              </div>
              <input
                type="range"
                min={30}
                max={90}
                step={1}
                value={rescueRatePct}
                onChange={(e) => setRescueRatePct(Number(e.target.value))}
                className="w-full accent-[#0F7A4D]"
              />
            </label>

            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="font-semibold text-[#141311]">Gemini fallback share (%)</span>
                <span className="font-mono tabular-nums font-bold text-[#141311]">{geminiFallbackPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={geminiFallbackPct}
                onChange={(e) => setGeminiFallbackPct(Number(e.target.value))}
                className="w-full accent-[#0F7A4D]"
              />
            </label>

            <label className="space-y-1">
              <span className="block font-semibold text-[#141311]">Avg LLM cost / fallback call (₹)</span>
              <input
                type="number"
                min={0}
                max={5}
                step={0.01}
                value={avgLlmCostInr}
                onChange={(e) => setAvgLlmCostInr(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 font-mono text-xs bg-[#F6F1E6] border border-[#141311]/25 rounded-md focus:outline-none focus:border-[#0F7A4D]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="block font-semibold text-[#141311]">BSP ₹ / msg</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.05}
                  value={whatsappMsgCostInr}
                  onChange={(e) => setWhatsappMsgCostInr(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 font-mono text-xs bg-[#F6F1E6] border border-[#141311]/25 rounded-md focus:outline-none focus:border-[#0F7A4D]"
                />
              </label>
              <label className="space-y-1">
                <span className="block font-semibold text-[#141311]">Msgs / chat</span>
                <input
                  type="number"
                  min={1}
                  max={15}
                  step={1}
                  value={msgsPerConv}
                  onChange={(e) => setMsgsPerConv(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 font-mono text-xs bg-[#F6F1E6] border border-[#141311]/25 rounded-md focus:outline-none focus:border-[#0F7A4D]"
                />
              </label>
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#1D1C1A] text-[#FCF9F2] border border-[#141311] rounded-lg p-4 space-y-4 shadow-print-sm">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#EDE5D5]/80">Cost / rescued shipment</p>
                <p
                  className={`font-poster font-black text-4xl leading-none tabular-nums mt-1 ${
                    economics.meetsTargetCost ? 'text-[#5EE0A4]' : 'text-[#FF857D]'
                  }`}
                >
                  {formatInr(economics.costPerRescuedInr)}
                </p>
                <p className="text-[11px] text-[#EDE5D5]/75 mt-1">
                  Target &lt; ₹10 ({economics.meetsTargetCost ? 'On target' : 'Above target'})
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#EDE5D5]/80">Projected RTO rate</p>
                <p
                  className={`font-poster font-black text-4xl leading-none tabular-nums mt-1 ${
                    economics.meetsTargetRto ? 'text-[#5EE0A4]' : 'text-[#F6C85F]'
                  }`}
                >
                  {economics.projectedRtoPct}%
                </p>
                <p className="text-[11px] text-[#EDE5D5]/75 mt-1">
                  Target &lt; 24% ({economics.meetsTargetRto ? 'On target' : 'Above target'})
                </p>
              </div>
            </div>

            <dl className="text-xs space-y-2 border-t border-[#FCF9F2]/20 pt-3">
              <div className="flex justify-between">
                <dt className="text-[#EDE5D5]/80">Contacted / rescued</dt>
                <dd className="font-mono tabular-nums text-[#FCF9F2]">
                  {economics.contactedCount.toLocaleString('en-IN')} / {economics.aiRescuedShipments.toLocaleString('en-IN')}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#EDE5D5]/80">RTOs avoided / month</dt>
                <dd className="font-mono tabular-nums text-[#FCF9F2]">{economics.rtoAvoided.toLocaleString('en-IN')}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#EDE5D5]/80">Monthly LLM cost</dt>
                <dd className="font-mono tabular-nums text-[#FCF9F2]">{formatInr(economics.monthlyLlmCostInr)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#EDE5D5]/80">Monthly messaging cost</dt>
                <dd className="font-mono tabular-nums text-[#FCF9F2]">{formatInr(economics.monthlyMessagingCostInr)}</dd>
              </div>
              <div className="flex justify-between font-bold border-t border-[#FCF9F2]/20 pt-2">
                <dt className="text-[#FCF9F2]">Net monthly savings</dt>
                <dd className="font-mono tabular-nums text-[#5EE0A4]">{formatInr(economics.netMonthlySavingsInr)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#EDE5D5]/80">Annualized net savings</dt>
                <dd className="font-mono tabular-nums text-[#FCF9F2]">{formatInr(economics.annualizedNetSavingsInr)}</dd>
              </div>
            </dl>
            <p className="text-[11px] text-[#EDE5D5]/70">
              Modelled using USD/INR = {data?.pricing_assumptions.usdToInr ?? 84}. Update rates as partner BSP or LLM billing changes.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
