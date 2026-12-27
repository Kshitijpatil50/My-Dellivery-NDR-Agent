import { ArrowRight, CheckCircle2, MessageSquare, RefreshCw, ShieldCheck } from 'lucide-react';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

const TARGETS = [
  {
    value: '31%→24%',
    label: 'RTO target',
    detail: 'Saves ₹150–200 return freight on every COD order rescued before hub dispatch.',
    accent: 'text-[#BD342B]',
  },
  {
    value: '>70%',
    label: 'Re-attempt success',
    detail: 'Customer confirms exact slot, landmark, pincode, or prepaid switch before we write.',
    accent: 'text-[#0F7A4D]',
  },
  {
    value: '<2 HRS',
    label: 'Median resolve',
    detail: 'First outreach goes out within 30 minutes instead of waiting on manual phone queues.',
    accent: 'text-[#0A3566]',
  },
];

const STEPS = [
  {
    index: '01',
    title: 'Detect every failed attempt',
    body: 'Combines TMS webhook events with resumable polling inside the 30 req/min limit, skipping suppressed phone hashes.',
    tagColor: 'text-[#D96228]',
  },
  {
    index: '02',
    title: 'Converse in four languages',
    body: 'Opens in English, Hindi (Devanagari), Hinglish (Roman), or Tamil based on customer preference and delivery city.',
    tagColor: 'text-[#0F7A4D]',
  },
  {
    index: '03',
    title: 'Validate & confirm before writing',
    body: 'Enforces IST dates (today to +3, never Sunday), checks pincode serviceability, and reads back details before every TMS write.',
    tagColor: 'text-[#E0A526]',
  },
  {
    index: '04',
    title: 'Idempotent sync & desk takeover',
    body: 'Every write uses a SHA-256 Idempotency-Key ledger with timeline verification so couriers never get duplicate runs.',
    tagColor: 'text-[#BD342B]',
  },
];

export function LandingPage({ onNavigate }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#EDE5D5] text-[#141311] flex flex-col">
      {/* Three-zone editorial top bar */}
      <header className="border-b-2 border-[#141311] bg-[#F6F1E6] sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-display font-black text-3xl tracking-tight leading-none whitespace-nowrap shrink-0 flex items-baseline"
            aria-label="Dellivery NDR Rescue"
          >
            <span className="text-[#BD342B] drop-shadow-[2px_2px_0_#141311]">DELL</span>
            <span className="text-[#0F7A4D] drop-shadow-[2px_2px_0_#141311]">IVERY</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#534D45]">
            <a href="#targets" className="hover:text-[#141311] transition-colors whitespace-nowrap shrink-0">
              Targets
            </a>
            <a href="#guardrails" className="hover:text-[#141311] transition-colors whitespace-nowrap shrink-0">
              Guardrails
            </a>
            <a href="#workflow" className="hover:text-[#141311] transition-colors whitespace-nowrap shrink-0">
              Pipeline
            </a>
            <a
              href="/console"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/console');
              }}
              className="hover:text-[#141311] transition-colors whitespace-nowrap shrink-0"
            >
              Desk Console
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onNavigate('/console')}
            className="px-4 py-2 text-xs font-semibold bg-[#141311] text-[#F6F1E6] rounded-md shadow-print-sm shadow-print-hover whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Console
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero band — warm halftone paper + bold condensed poster headline */}
        <section className="bg-paper-dots border-b border-[#141311]/15">
          <div className="max-w-6xl mx-auto px-6 py-16 md:py-24 space-y-8">
            <div className="flex items-center justify-between gap-4">
              <p className="text-xs font-semibold tracking-wide text-[#534D45]">
                Last-Mile Operations Pilot · Gurugram NDR Desk · 4 Languages
              </p>
              <div className="hidden sm:block -rotate-2 bg-[#0F7A4D] text-[#FCF9F2] px-3 py-1.5 rounded-sm border border-[#141311] shadow-print-sm text-xs font-display font-bold tracking-wide leading-none">
                &lt;₹10 PER RESCUE
              </div>
            </div>

            <div className="space-y-4">
              <h1 className="font-display font-black uppercase text-[clamp(3.25rem,8vw,6.25rem)] leading-[0.88] tracking-[-0.015em] text-[#141311] text-balance">
                RESCUE FAILED COD
                <br />
                BEFORE THEY RETURN.
              </h1>
              <div className="h-[5px] w-full bg-[#141311]" aria-hidden="true" />
            </div>

            <div className="grid md:grid-cols-12 gap-8 items-end pt-2">
              <p className="md:col-span-7 text-base md:text-lg text-[#2C2824] max-w-2xl leading-relaxed">
                About 18% of COD shipments miss the first attempt. Instead of spreadsheet calling, this desk reaches customers in English, Hindi, Hinglish, and Tamil, confirms the fix, writes safely to the TMS, and lets operators take over anytime.
              </p>

              <div className="md:col-span-5 flex flex-wrap md:justify-end items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('/console')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold bg-[#BD342B] text-[#FCF9F2] border border-[#141311] rounded-md shadow-print shadow-print-hover cursor-pointer"
                >
                  Open Live Desk
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#workflow"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#141311] bg-[#F6F1E6] border border-[#141311] rounded-md shadow-print-sm shadow-print-hover"
                >
                  See Pipeline
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Big condensed numbers on warm paper (editorial stat triad) */}
        <section id="targets" className="bg-paper-grain border-b border-[#141311]/15">
          <div className="max-w-6xl mx-auto px-6 py-16 md:py-20 grid md:grid-cols-3 gap-12">
            {TARGETS.map((item) => (
              <div key={item.label} className="space-y-3 animate-fade-up">
                <p className={`font-display font-black uppercase text-6xl md:text-7xl leading-none tracking-[-0.02em] tabular-nums ${item.accent}`}>
                  {item.value}
                </p>
                <p className="font-display font-bold uppercase text-2xl leading-none text-[#141311]">
                  {item.label}
                </p>
                <p className="text-sm text-[#534D45] leading-relaxed max-w-xs">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Deep matte charcoal manifesto band */}
        <section className="bg-charcoal-grain text-[#F3ECDD]">
          <div className="max-w-5xl mx-auto px-6 py-20 md:py-24 space-y-6">
            <p className="font-sans text-2xl md:text-[2rem] font-medium leading-[1.45] tracking-[-0.01em] text-balance">
              What if every missed delivery heard from you in thirty minutes instead of two days? What if customers picked a real slot in Hindi, Tamil, or Hinglish instead of ignoring unknown calls? What if couriers never got sent out twice on the same bad address?
            </p>
            <p className="text-xs font-mono tracking-wide text-[#E0A526]">
              Mon–Sat · Asia/Kolkata (IST) · Deterministic rules first, Gemini fallback only when unclear
            </p>
          </div>
        </section>

        {/* Editorial crimson band — live guardrails & desk takeover */}
        <section id="guardrails" className="bg-[#BD342B] text-[#F6F1E6]">
          <div className="max-w-6xl mx-auto px-6 py-20 md:py-24 space-y-8">
            <div className="space-y-3 text-center">
              <h2 className="font-display font-black uppercase text-[clamp(3rem,7vw,5.25rem)] leading-[0.88] tracking-[-0.01em]">
                PILOT GUARDRAILS
              </h2>
              <div className="h-[4px] w-full max-w-4xl mx-auto bg-[#F6F1E6]" aria-hidden="true" />
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 pt-2">
              <div className="bg-[#F6F1E6] text-[#141311] border border-[#141311] rounded-md p-5 space-y-2.5 shadow-print-sm">
                <CheckCircle2 className="w-5 h-5 text-[#0F7A4D]" />
                <h3 className="text-sm font-bold">Confirm before write</h3>
                <p className="text-xs text-[#534D45] leading-relaxed">
                  Reads back date, slot, or address before saving. Repeated &ldquo;yes&rdquo; never double-books a courier run.
                </p>
              </div>
              <div className="bg-[#F6F1E6] text-[#141311] border border-[#141311] rounded-md p-5 space-y-2.5 shadow-print-sm">
                <ShieldCheck className="w-5 h-5 text-[#0A3566]" />
                <h3 className="text-sm font-bold">Zero raw PII leaks</h3>
                <p className="text-xs text-[#534D45] leading-relaxed">
                  Phone numbers, pincodes, and street addresses are never sent to Gemini or printed in logs.
                </p>
              </div>
              <div className="bg-[#F6F1E6] text-[#141311] border border-[#141311] rounded-md p-5 space-y-2.5 shadow-print-sm">
                <MessageSquare className="w-5 h-5 text-[#BD342B]" />
                <h3 className="text-sm font-bold">STOP always wins</h3>
                <p className="text-xs text-[#534D45] leading-relaxed">
                  Opt-out requests suppress the hashed phone immediately — even during human desk takeover.
                </p>
              </div>
              <div className="bg-[#F6F1E6] text-[#141311] border border-[#141311] rounded-md p-5 space-y-2.5 shadow-print-sm">
                <RefreshCw className="w-5 h-5 text-[#D96228]" />
                <h3 className="text-sm font-bold">Lost-write recovery</h3>
                <p className="text-xs text-[#534D45] leading-relaxed">
                  Retries with the same Idempotency-Key and checks the TMS timeline before confirming done.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-center items-center gap-3 pt-4">
              <button
                type="button"
                onClick={() => onNavigate('/console')}
                className="px-6 py-2.5 text-sm font-semibold bg-[#F6F1E6] text-[#141311] border border-[#141311] rounded-md shadow-print-sm shadow-print-hover cursor-pointer"
              >
                Open Operator Console
              </button>
              <a
                href="#workflow"
                className="px-6 py-2.5 text-sm font-semibold bg-[#141311] text-[#F6F1E6] border border-[#141311] rounded-md shadow-print-sm shadow-print-hover"
              >
                Explore Pipeline
              </a>
            </div>
          </div>
        </section>

        {/* Deep ink navy band — 4-step pipeline */}
        <section id="workflow" className="bg-[#0A3566] text-[#F6F1E6]">
          <div className="max-w-6xl mx-auto px-6 py-20 md:py-24 space-y-10">
            <div className="space-y-3 text-center">
              <h2 className="font-display font-black uppercase text-[clamp(3rem,7vw,5.25rem)] leading-[0.88] tracking-[-0.01em]">
                HOW IT WORKS
              </h2>
              <div className="h-[4px] w-full max-w-4xl mx-auto bg-[#F6F1E6]" aria-hidden="true" />
              <p className="text-sm md:text-base text-[#EDE5D5]/90 max-w-xl mx-auto pt-1">
                Deterministic rules own dates, addresses, pincodes, confirmations, and TMS writes. Gemini only helps classify ambiguous customer intent.
              </p>
            </div>

            <div className="grid md:grid-cols-2 gap-5">
              {STEPS.map((step) => (
                <div
                  key={step.index}
                  className="bg-[#F6F1E6] text-[#141311] border border-[#141311] rounded-md p-6 space-y-2 shadow-print-sm"
                >
                  <span className={`font-display font-black text-3xl leading-none tabular-nums ${step.tagColor}`}>
                    {step.index}
                  </span>
                  <h3 className="text-base font-bold text-[#141311]">{step.title}</h3>
                  <p className="text-sm text-[#534D45] leading-relaxed">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#EDE5D5] border-t border-[#141311]/15">
        <div className="max-w-6xl mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#534D45]">
          <span className="font-display font-black text-lg tracking-tight text-[#141311]">
            DELLIVERY NDR RESCUE
          </span>
          <div className="flex items-center gap-6">
            <a
              href="/console"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/console');
              }}
              className="font-medium text-[#141311] hover:text-[#BD342B] transition-colors"
            >
              Operator Console
            </a>
            <span>Mon–Sat · Asia/Kolkata (IST)</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
