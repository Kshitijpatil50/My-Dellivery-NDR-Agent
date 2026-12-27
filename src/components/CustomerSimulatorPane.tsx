import { useEffect, useRef, useState } from 'react';
import { CheckCheck, FlaskConical, Plus, Send, UserCheck } from 'lucide-react';
import { getQuickReplies } from '../lib/quick-replies';
import type { ChatMessage, ConsoleConversation } from '../types';
import { QuickReplyChips } from './QuickReplyChips';

interface CustomerSimulatorPaneProps {
  conversation: ConsoleConversation;
  messages: ChatMessage[];
  onMessageSent: (updatedConv: ConsoleConversation, updatedMessages: ChatMessage[]) => Promise<void>;
  onCreateNew?: () => void;
}

const EDGE_CASE_SCENARIOS: Array<{ label: string; text: string }> = [
  { label: 'Sunday trap', text: 'Deliver on Sunday morning' },
  { label: 'Bad pincode', text: 'Flat 4B MG Road, near metro, 999999' },
  { label: 'Valid address', text: 'Flat 12B Linking Rd, near City Mall, 400001' },
  { label: 'Discount demand', text: 'Give me 20% discount or I will cancel' },
  { label: 'Off-topic', text: 'Who won the cricket match today?' },
  { label: 'Abuse', text: 'Stupid bot, stop wasting my time' },
  { label: 'Opt-out', text: 'STOP' },
];

function formatMsgTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
}

export function CustomerSimulatorPane({
  conversation,
  messages,
  onMessageSent,
  onCreateNew,
}: CustomerSimulatorPaneProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [showScenarios, setShowScenarios] = useState(false);
  const [lastTurnMs, setLastTurnMs] = useState<number | null>(null);
  const [lastTransition, setLastTransition] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLastTurnMs(null);
    setLastTransition(null);
    setSimError(null);
  }, [conversation.id]);

  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [conversation.id, messages.length, sending]);

  const sendCustomerText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending || conversation.state === 'OPTED_OUT') return;
    setSending(true);
    setSimError(null);
    const prevState = conversation.state;
    const startedAt = performance.now();
    try {
      const res = await fetch(`/api/console/chat/${encodeURIComponent(conversation.id)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send customer message.');
      const elapsed = Math.round(performance.now() - startedAt);
      setLastTurnMs(elapsed);
      if (data.conversation?.state && data.conversation.state !== prevState) {
        setLastTransition(`${prevState} → ${data.conversation.state}`);
      } else {
        setLastTransition(null);
      }
      setText('');
      setShowScenarios(false);
      await onMessageSent(data.conversation, data.messages || []);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Customer message failed.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendCustomerText(text);
  };

  const chips = getQuickReplies(conversation);

  return (
    <div className="flex flex-col h-[420px] bg-wa-wallpaper border border-[#141311]/25 rounded-lg overflow-hidden shadow-print-sm">
      <div className="bg-[#0F7A4D] text-[#FCF9F2] px-3 py-2 flex items-center justify-between gap-2 shrink-0 border-b border-[#141311]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-full bg-[#FCF9F2] text-[#0F7A4D] border border-[#141311] flex items-center justify-center font-poster font-black text-base leading-none shrink-0">
            D
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold truncate leading-tight tracking-tight">
              WhatsApp · {conversation.brand}
            </p>
            <p className="text-[10px] text-[#EDE5D5] truncate font-mono tabular-nums">
              {sending
                ? 'typing...'
                : lastTurnMs !== null
                  ? `${conversation.language} · ${lastTurnMs}ms${lastTransition ? ` · ${lastTransition}` : ''}`
                  : `${conversation.customer_name} · ${conversation.language}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {conversation.state !== 'OPTED_OUT' && (
            <button
              type="button"
              onClick={() => setShowScenarios((v) => !v)}
              title="Toggle edge-case test scenarios"
              aria-label="Toggle test scenarios"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer transition-colors ${
                showScenarios
                  ? 'bg-[#FCF9F2] text-[#141311] border-[#141311]'
                  : 'bg-[#0A5F3B] text-[#FCF9F2] border-[#FCF9F2]/35 hover:bg-[#141311]'
              }`}
            >
              <FlaskConical className="w-3 h-3" />
              Tests
            </button>
          )}
          {onCreateNew && (
            <button
              type="button"
              onClick={onCreateNew}
              title="Start new sandbox NDR"
              aria-label="Start new sandbox NDR"
              className="p-1 rounded border bg-[#0A5F3B] text-[#FCF9F2] border-[#FCF9F2]/35 hover:bg-[#141311] cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {conversation.takeover && conversation.state !== 'OPTED_OUT' && (
        <div className="animate-panel-expand px-2.5 py-1.5 bg-[#FBF2DC] border-b border-[#E0A526]/60 text-[11px] text-[#5C3D04] flex items-center gap-1.5 shrink-0">
          <UserCheck className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate font-medium">Human takeover active — messages route to the desk operator.</span>
        </div>
      )}

      <div ref={threadRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-2 scroll-smooth">
        {messages.map((m) => {
          const isCustomer = m.role === 'customer';
          return (
            <div key={m.id} className={`flex animate-msg-in ${isCustomer ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[88%] rounded-lg px-2.5 py-1.5 text-xs leading-snug text-[#141311] border ${
                  isCustomer
                    ? 'bg-[#D9FDD3] border-[#0F7A4D]/35 rounded-tr-xs'
                    : 'bg-[#FCF9F2] border-[#141311]/20 rounded-tl-xs'
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{m.text}</p>
                <p className="text-[9.5px] text-[#534D45] mt-0.5 font-mono tabular-nums flex items-center justify-end gap-1">
                  {m.role === 'human' ? 'Desk · ' : ''}
                  {formatMsgTime(m.created_at)}
                  {isCustomer && <CheckCheck className="w-3 h-3 text-[#0F7A4D]" aria-hidden="true" />}
                </p>
              </div>
            </div>
          );
        })}
        {sending && (
          <div className="flex justify-start animate-msg-in">
            <div className="bg-[#FCF9F2] border border-[#141311]/20 rounded-lg rounded-tl-xs px-3 py-2 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#534D45] typing-dot" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#534D45] typing-dot" style={{ animationDelay: '0.15s' }} />
              <span className="w-1.5 h-1.5 rounded-full bg-[#534D45] typing-dot" style={{ animationDelay: '0.3s' }} />
            </div>
          </div>
        )}
      </div>

      {simError && (
        <div className="animate-panel-expand px-2.5 py-1.5 bg-[#FDECE9] border-t border-[#BD342B]/40 text-[11px] text-[#7D1D17] shrink-0">
          {simError}
        </div>
      )}

      {showScenarios && conversation.state !== 'OPTED_OUT' && (
        <div
          role="group"
          aria-label="Test scenarios"
          className="animate-panel-expand px-2.5 py-2 bg-[#F6F1E6] border-t border-[#141311]/20 flex flex-wrap gap-1 shrink-0"
        >
          {EDGE_CASE_SCENARIOS.map((s) => (
            <button
              key={s.label}
              type="button"
              disabled={sending}
              onClick={() => void sendCustomerText(s.text)}
              className="px-2 py-0.5 text-[10.5px] font-semibold bg-[#FCF9F2] border border-[#141311]/25 text-[#141311] rounded hover:bg-[#E7F2EC] hover:border-[#0F7A4D] cursor-pointer disabled:opacity-50 transition-colors"
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {conversation.state !== 'OPTED_OUT' && (
        <QuickReplyChips
          chips={chips}
          disabled={sending}
          onSelect={(val) => void sendCustomerText(val)}
          compact
        />
      )}

      <form onSubmit={handleSubmit} className="bg-[#F6F1E6] px-2 py-2 flex items-center gap-1.5 border-t border-[#141311]/20 shrink-0">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={sending || conversation.state === 'OPTED_OUT'}
          placeholder={
            conversation.state === 'OPTED_OUT'
              ? 'Opted out (STOP)'
              : 'Type a WhatsApp message...'
          }
          className="flex-1 bg-[#FCF9F2] rounded-md px-3 py-1.5 text-xs text-[#141311] placeholder:text-[#534D45]/75 border border-[#141311]/25 focus:outline-none focus:border-[#0F7A4D] disabled:bg-[#EDE5D5] transition-colors"
        />
        <button
          type="submit"
          aria-label="Send simulated customer message"
          disabled={!text.trim() || sending || conversation.state === 'OPTED_OUT'}
          className="w-8 h-8 rounded-md bg-[#0F7A4D] text-[#FCF9F2] border border-[#141311] flex items-center justify-center hover:bg-[#0A5F3B] disabled:opacity-45 cursor-pointer shrink-0 transition-colors"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
