import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCheck, Send } from 'lucide-react';
import { QuickReplyChips } from '../components/QuickReplyChips';
import { getQuickReplies } from '../lib/quick-replies';
import type { ChatMessage, ConsoleConversation } from '../types';

interface CustomerChatPageProps {
  conversationId: string;
  onNavigate: (path: string) => void;
}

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

export function CustomerChatPage({ conversationId, onNavigate }: CustomerChatPageProps) {
  const [conv, setConv] = useState<ConsoleConversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadChat = useCallback(async () => {
    try {
      const res = await fetch(`/api/console/conversations/${encodeURIComponent(conversationId)}`);
      if (!res.ok) {
        throw new Error(res.status === 404 ? 'Conversation not found.' : 'Could not load chat.');
      }
      const data = await res.json();
      if (!sendingRef.current) {
        setConv(data.conversation);
        setMessages(data.messages || []);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load chat.');
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    loadChat();
    const timer = window.setInterval(loadChat, 3000);
    return () => window.clearInterval(timer);
  }, [loadChat]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const sendText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending || conv?.state === 'OPTED_OUT') return;
    const wasDraft = rawText === text;
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch(`/api/console/chat/${encodeURIComponent(conversationId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Message failed to send.');
      if (wasDraft) setText('');
      setConv(data.conversation);
      setMessages(data.messages || []);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Message failed.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendText(text);
  };

  const quickReplies = getQuickReplies(conv);

  return (
    <div className="min-h-screen bg-paper-dots flex items-center justify-center sm:p-6">
      <div className="w-full sm:max-w-[430px] h-screen sm:h-[760px] bg-wa-wallpaper sm:rounded-xl sm:border sm:border-[#141311] sm:shadow-print flex flex-col overflow-hidden">
        {/* WhatsApp-style header on zine green */}
        <header className="bg-[#0F7A4D] text-[#FCF9F2] px-3 py-3 flex items-center gap-3 shrink-0 border-b border-[#141311]">
          <button
            type="button"
            aria-label="Back to console"
            onClick={() => onNavigate('/console')}
            className="p-1.5 rounded-md border border-[#FCF9F2]/30 hover:bg-[#0A5F3B] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="w-9 h-9 rounded-full bg-[#FCF9F2] text-[#0F7A4D] border border-[#141311] flex items-center justify-center font-poster font-black text-xl leading-none shrink-0">
            D
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-poster font-black uppercase text-xl leading-none tracking-wide truncate">
              Dellivery {conv ? `· ${conv.brand}` : ''}
            </p>
            <p className="text-[11px] font-mono text-[#EDE5D5] truncate mt-0.5 tabular-nums">
              {sending
                ? 'typing...'
                : conv
                  ? `${conv.awb} · ${conv.language}`
                  : 'Delivery Support'}
            </p>
          </div>
        </header>

        {/* Message thread */}
        <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-2.5 scroll-smooth">
          {loading ? (
            <p className="text-xs text-[#534D45] text-center py-8 font-mono">Loading messages...</p>
          ) : error && messages.length === 0 ? (
            <div className="bg-[#FCF9F2] border border-[#BD342B] rounded-lg p-4 text-center space-y-2 shadow-print-sm">
              <p className="text-xs text-[#7D1D17] font-medium">{error}</p>
              <button
                type="button"
                onClick={() => onNavigate('/console')}
                className="text-xs font-bold text-[#141311] underline cursor-pointer"
              >
                Return to console
              </button>
            </div>
          ) : messages.length === 0 ? (
            <p className="text-xs text-[#534D45] text-center py-8">No messages yet.</p>
          ) : (
            messages.map((m) => {
              const isCustomer = m.role === 'customer';
              return (
                <div
                  key={m.id}
                  className={`flex animate-msg-in ${isCustomer ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-lg px-3 py-2 text-[13.5px] leading-snug text-[#141311] border ${
                      isCustomer
                        ? 'bg-[#D9FDD3] border-[#0F7A4D]/35 rounded-tr-xs'
                        : 'bg-[#FCF9F2] border-[#141311]/20 rounded-tl-xs'
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{m.text}</p>
                    <p className="text-[10px] text-[#534D45] mt-1 font-mono tabular-nums flex items-center justify-end gap-1">
                      {m.role === 'human' ? 'Desk · ' : ''}
                      {formatMsgTime(m.created_at)}
                      {isCustomer && <CheckCheck className="w-3 h-3 text-[#0F7A4D]" aria-hidden="true" />}
                    </p>
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex justify-start animate-msg-in">
              <div className="bg-[#FCF9F2] border border-[#141311]/20 rounded-lg rounded-tl-xs px-3 py-2.5 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#534D45] typing-dot" />
                <span className="w-1.5 h-1.5 rounded-full bg-[#534D45] typing-dot" style={{ animationDelay: '0.15s' }} />
                <span className="w-1.5 h-1.5 rounded-full bg-[#534D45] typing-dot" style={{ animationDelay: '0.3s' }} />
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {(sendError || (error && messages.length > 0)) && (
          <div className="px-3 py-1.5 bg-[#FDECE9] border-t border-[#BD342B]/40 text-xs text-[#7D1D17]">
            {sendError || error}
          </div>
        )}

        {/* WhatsApp-style quick-reply chips */}
        {quickReplies.length > 0 && (
          <QuickReplyChips
            chips={quickReplies}
            disabled={sending}
            onSelect={(val) => void sendText(val)}
          />
        )}

        {/* Input bar */}
        <form onSubmit={handleSend} className="bg-[#F6F1E6] border-t border-[#141311]/20 px-2.5 py-2.5 flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={sending || conv?.state === 'OPTED_OUT'}
            placeholder={
              conv?.state === 'OPTED_OUT'
                ? 'Opted out (STOP)'
                : 'Type a message...'
            }
            className="flex-1 bg-[#FCF9F2] rounded-md px-3.5 py-2 text-sm text-[#141311] placeholder:text-[#534D45]/75 border border-[#141311]/25 focus:outline-none focus:border-[#0F7A4D] disabled:bg-[#EDE5D5]"
          />
          <button
            type="submit"
            aria-label="Send message"
            disabled={!text.trim() || sending || conv?.state === 'OPTED_OUT'}
            className="w-10 h-10 rounded-md bg-[#0F7A4D] text-[#FCF9F2] border border-[#141311] flex items-center justify-center hover:bg-[#0A5F3B] disabled:opacity-45 cursor-pointer shrink-0 transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
