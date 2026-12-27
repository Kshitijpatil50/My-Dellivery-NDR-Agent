import type { QuickReplyChip } from '../lib/quick-replies';

interface QuickReplyChipsProps {
  chips: QuickReplyChip[];
  disabled?: boolean;
  onSelect: (text: string) => void;
  compact?: boolean;
}

export function QuickReplyChips({
  chips,
  disabled = false,
  onSelect,
  compact = false,
}: QuickReplyChipsProps) {
  if (chips.length === 0) return null;

  return (
    <div
      role="group"
      aria-label="Quick replies"
      className={`flex flex-wrap gap-1.5 ${compact ? 'px-2.5 py-2' : 'px-3 py-2'} bg-[#F6F1E6] border-t border-[#141311]/15`}
    >
      {chips.map((chip) => {
        const styleClass =
          chip.kind === 'stop'
            ? 'bg-[#FCF9F2] border-[#BD342B]/50 text-[#BD342B] hover:bg-[#FDECE9]'
            : chip.kind === 'confirm'
              ? chip.id === 'confirm-yes'
                ? 'bg-[#0F7A4D] border-[#141311] text-[#FCF9F2] hover:bg-[#0A5F3B]'
                : 'bg-[#FCF9F2] border-[#141311]/30 text-[#141311] hover:bg-[#EDE5D5]'
              : chip.kind === 'date'
                ? 'bg-[#FCF9F2] border-[#0F7A4D]/45 text-[#0A5F3B] hover:bg-[#E7F2EC]'
                : chip.kind === 'slot'
                  ? 'bg-[#FCF9F2] border-[#141311]/25 text-[#141311] hover:bg-[#EDE5D5]'
                  : 'bg-[#FCF9F2] border-[#141311]/25 text-[#141311] hover:bg-[#EDE5D5]';

        return (
          <button
            key={chip.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(chip.text)}
            className={`px-2.5 py-1 rounded-sm border font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
              compact ? 'text-[11px]' : 'text-xs'
            } ${styleClass}`}
          >
            {chip.label}
          </button>
        );
      })}
    </div>
  );
}
