import { ArrowRight, BellRing, X } from 'lucide-react';

export interface AlertToastItem {
  id: string;
  conversationId: string | null;
  awb: string;
  brand: string;
  title: string;
  detail: string;
  isUrgent: boolean;
}

interface AlertToastStackProps {
  items: AlertToastItem[];
  onDismiss: (id: string) => void;
  onOpenConversation: (conversationId: string) => void;
}

export function AlertToastStack({ items, onDismiss, onOpenConversation }: AlertToastStackProps) {
  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2.5 sm:w-88 pointer-events-none"
    >
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          className={`pointer-events-auto animate-toast-enter relative overflow-hidden rounded-lg border border-[#141311] shadow-print ${
            item.isUrgent ? 'bg-[#1D1C1A] text-[#FCF9F2]' : 'bg-[#FCF9F2] text-[#141311]'
          }`}
        >
          <div className="px-3.5 py-3 flex items-start gap-2.5">
            <span
              className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#141311] animate-bell-ring ${
                item.isUrgent ? 'bg-[#BD342B] text-[#FCF9F2]' : 'bg-[#E0A526] text-[#141311]'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
            </span>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-poster font-black uppercase text-base leading-none tracking-wide truncate">
                  {item.title}
                </p>
                <button
                  type="button"
                  aria-label="Dismiss alert notification"
                  onClick={() => onDismiss(item.id)}
                  className={`shrink-0 cursor-pointer transition-colors ${
                    item.isUrgent
                      ? 'text-[#EDE5D5]/70 hover:text-[#FCF9F2]'
                      : 'text-[#534D45] hover:text-[#141311]'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className={`text-xs font-mono truncate ${item.isUrgent ? 'text-[#E0A526]' : 'text-[#0F7A4D]'}`}>
                {item.awb} · {item.brand}
              </p>
              <p className={`text-[11px] leading-snug ${item.isUrgent ? 'text-[#EDE5D5]/85' : 'text-[#534D45]'}`}>
                {item.detail}
              </p>

              {item.conversationId && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenConversation(item.conversationId!);
                    onDismiss(item.id);
                  }}
                  className={`mt-1 inline-flex items-center gap-1 text-[11px] font-bold underline underline-offset-2 cursor-pointer transition-opacity hover:opacity-80 ${
                    item.isUrgent ? 'text-[#FCF9F2]' : 'text-[#141311]'
                  }`}
                >
                  Open chat
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Compositor-only countdown progress bar */}
          <div
            aria-hidden="true"
            className={`h-1 w-full origin-left animate-toast-progress ${
              item.isUrgent ? 'bg-[#BD342B]' : 'bg-[#0F7A4D]'
            }`}
          />
        </div>
      ))}
    </div>
  );
}
