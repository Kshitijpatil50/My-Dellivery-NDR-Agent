import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Send } from 'lucide-react';
import { getOperatorMacros, type MacroCategory } from '../lib/operator-macros';
import type { Language } from '../types';

interface TakeoverMacroBarProps {
  defaultLanguage: Language;
  brand: string;
  awb: string;
  disabled?: boolean;
  onInsert: (text: string) => void;
  onQuickSend: (text: string) => void;
}

const CATEGORY_OPTIONS: Array<{ value: 'all' | MacroCategory; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'delivery', label: 'Delivery' },
  { value: 'address', label: 'Address' },
  { value: 'payment', label: 'Payment' },
  { value: 'policy', label: 'Policy' },
  { value: 'rto', label: 'RTO' },
];

const LANG_OPTIONS: Array<{ value: Language; label: string }> = [
  { value: 'en', label: 'EN' },
  { value: 'hi', label: 'HI' },
  { value: 'hinglish', label: 'Hinglish' },
  { value: 'ta', label: 'TA' },
];

export function TakeoverMacroBar({
  defaultLanguage,
  brand,
  awb,
  disabled = false,
  onInsert,
  onQuickSend,
}: TakeoverMacroBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [lang, setLang] = useState<Language>(defaultLanguage);
  const [category, setCategory] = useState<'all' | MacroCategory>('all');

  useEffect(() => {
    setLang(defaultLanguage);
  }, [defaultLanguage, awb]);

  const allMacros = useMemo(
    () => getOperatorMacros(lang, { brand, awb }),
    [lang, brand, awb]
  );

  const filteredMacros = useMemo(
    () => (category === 'all' ? allMacros : allMacros.filter((m) => m.category === category)),
    [allMacros, category]
  );

  return (
    <div className="bg-[#F6F1E6] border-t border-[#141311]/15 shrink-0">
      {expanded && (
        <div
          role="region"
          aria-label="Takeover macro library"
          className="animate-panel-expand px-2.5 py-2 border-b border-[#141311]/20 bg-[#FCF9F2] max-h-[176px] overflow-y-auto space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setCategory(opt.value)}
                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border cursor-pointer transition-colors ${
                    category === opt.value
                      ? 'bg-[#0F7A4D] border-[#141311] text-[#FCF9F2]'
                      : 'bg-[#F6F1E6] border-[#141311]/20 text-[#141311] hover:bg-[#EDE5D5]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-0.5 bg-[#EDE5D5] p-0.5 rounded border border-[#141311]/15">
              {LANG_OPTIONS.map((lo) => (
                <button
                  key={lo.value}
                  type="button"
                  onClick={() => setLang(lo.value)}
                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded cursor-pointer transition-colors ${
                    lang === lo.value
                      ? 'bg-[#141311] text-[#FCF9F2]'
                      : 'text-[#534D45] hover:text-[#141311]'
                  }`}
                >
                  {lo.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            {filteredMacros.map((macro) => (
              <div
                key={`${lang}-${macro.id}`}
                className="p-2 rounded border border-[#141311]/15 bg-[#F6F1E6]/75 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#141311]">{macro.label}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        onInsert(macro.text);
                        setExpanded(false);
                      }}
                      className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#FCF9F2] border border-[#141311]/25 text-[#141311] rounded hover:bg-[#EDE5D5] disabled:opacity-50 cursor-pointer transition-colors"
                    >
                      Insert
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        onQuickSend(macro.text);
                        setExpanded(false);
                      }}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold bg-[#141311] text-[#FCF9F2] rounded hover:bg-[#BD342B] disabled:opacity-50 cursor-pointer transition-colors"
                    >
                      <Send className="w-2.5 h-2.5" />
                      Send
                    </button>
                  </div>
                </div>
                <p className="text-[10.5px] leading-snug text-[#534D45] line-clamp-2">{macro.text}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Compact 1-click macro strip */}
      <div className="px-2.5 py-1.5 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label="Toggle takeover macro library"
          className={`inline-flex items-center gap-0.5 px-2 py-0.5 text-[10.5px] font-bold rounded border shrink-0 cursor-pointer transition-colors ${
            expanded
              ? 'bg-[#0F7A4D] border-[#141311] text-[#FCF9F2]'
              : 'bg-[#E7F2EC] border-[#0F7A4D]/50 text-[#0A5F3B] hover:bg-[#0F7A4D] hover:text-[#FCF9F2]'
          }`}
        >
          Macros
          {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
        </button>

        <div
          aria-label="Canned reply macros"
          className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1"
        >
          {allMacros.slice(0, 5).map((macro) => (
            <button
              key={`${lang}-strip-${macro.id}`}
              type="button"
              disabled={disabled}
              onClick={() => onInsert(macro.text)}
              title={macro.text}
              className="px-2 py-0.5 text-[10.5px] font-medium bg-[#FCF9F2] border border-[#141311]/20 text-[#141311] rounded hover:bg-[#E7F2EC] hover:border-[#0F7A4D] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition-colors"
            >
              {macro.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
