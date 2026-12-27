import type { ConsoleConversation, Language } from '../types';

export type QuickReplyKind = 'date' | 'slot' | 'confirm' | 'action' | 'stop';

export interface QuickReplyChip {
  id: string;
  label: string;
  text: string;
  kind: QuickReplyKind;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getValidIstDates(now: Date): Array<{ offset: number; iso: string; shortLabel: string }> {
  const out: Array<{ offset: number; iso: string; shortLabel: string }> = [];
  for (let offset = 0; offset <= 3; offset++) {
    const shifted = new Date(now.getTime() + IST_OFFSET_MS);
    shifted.setUTCDate(shifted.getUTCDate() + offset);
    const weekday = shifted.getUTCDay();
    if (weekday === 0) continue; // Never Sunday
    const year = shifted.getUTCFullYear();
    const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const day = String(shifted.getUTCDate()).padStart(2, '0');
    const iso = `${year}-${month}-${day}`;
    const shortLabel = `${WEEKDAYS_SHORT[weekday]} ${shifted.getUTCDate()} ${MONTHS_SHORT[shifted.getUTCMonth()]}`;
    out.push({ offset, iso, shortLabel });
  }
  return out;
}

function dateLabelAndText(
  offset: number,
  iso: string,
  shortLabel: string,
  lang: Language
): { label: string; text: string } {
  if (offset === 0) {
    if (lang === 'hi') return { label: 'आज', text: 'आज भेज दीजिए' };
    if (lang === 'hinglish') return { label: 'Aaj', text: 'Aaj bhej do' };
    if (lang === 'ta') return { label: 'இன்று', text: 'இன்று அனுப்புங்கள்' };
    return { label: 'Today', text: 'Deliver today' };
  }
  if (offset === 1) {
    if (lang === 'hi') return { label: 'कल', text: 'कल भेज दीजिए' };
    if (lang === 'hinglish') return { label: 'Kal', text: 'Kal bhej do' };
    if (lang === 'ta') return { label: 'நாளை', text: 'நாளை அனுப்புங்கள்' };
    return { label: 'Tomorrow', text: 'Deliver tomorrow' };
  }
  // Explicit ISO date parses reliably in all languages
  return { label: shortLabel, text: `Deliver ${iso}` };
}

function slotChips(lang: Language): QuickReplyChip[] {
  if (lang === 'hi') {
    return [
      { id: 'slot-morning', label: 'सुबह', text: 'सुबह', kind: 'slot' },
      { id: 'slot-afternoon', label: 'दोपहर', text: 'दोपहर', kind: 'slot' },
      { id: 'slot-evening', label: 'शाम', text: 'शाम', kind: 'slot' },
    ];
  }
  if (lang === 'hinglish') {
    return [
      { id: 'slot-morning', label: 'Subah', text: 'Subah', kind: 'slot' },
      { id: 'slot-afternoon', label: 'Dopahar', text: 'Dopahar', kind: 'slot' },
      { id: 'slot-evening', label: 'Shaam', text: 'Shaam', kind: 'slot' },
    ];
  }
  if (lang === 'ta') {
    return [
      { id: 'slot-morning', label: 'காலை', text: 'காலை', kind: 'slot' },
      { id: 'slot-afternoon', label: 'மதியம்', text: 'மதியம்', kind: 'slot' },
      { id: 'slot-evening', label: 'மாலை', text: 'மாலை', kind: 'slot' },
    ];
  }
  return [
    { id: 'slot-morning', label: 'Morning', text: 'Morning', kind: 'slot' },
    { id: 'slot-afternoon', label: 'Afternoon', text: 'Afternoon', kind: 'slot' },
    { id: 'slot-evening', label: 'Evening', text: 'Evening', kind: 'slot' },
  ];
}

function confirmChips(lang: Language): QuickReplyChip[] {
  if (lang === 'hi') {
    return [
      { id: 'confirm-yes', label: 'हाँ, सही है', text: 'हाँ, सही है', kind: 'confirm' },
      { id: 'confirm-no', label: 'नहीं, बदलें', text: 'नहीं', kind: 'confirm' },
    ];
  }
  if (lang === 'hinglish') {
    return [
      { id: 'confirm-yes', label: 'Haan, sahi hai', text: 'Haan sahi hai', kind: 'confirm' },
      { id: 'confirm-no', label: 'Nahi, change', text: 'Nahi', kind: 'confirm' },
    ];
  }
  if (lang === 'ta') {
    return [
      { id: 'confirm-yes', label: 'ஆம், சரி', text: 'ஆம், சரி', kind: 'confirm' },
      { id: 'confirm-no', label: 'இல்லை', text: 'இல்லை', kind: 'confirm' },
    ];
  }
  return [
    { id: 'confirm-yes', label: 'Yes, confirm', text: 'Yes, confirm', kind: 'confirm' },
    { id: 'confirm-no', label: 'No, change', text: 'No', kind: 'confirm' },
  ];
}

function cancelChip(lang: Language): QuickReplyChip {
  if (lang === 'hi') return { id: 'act-rto', label: 'रद्द करें (RTO)', text: 'रद्द कीजिए', kind: 'action' };
  if (lang === 'hinglish') return { id: 'act-rto', label: 'Cancel karo', text: 'Cancel karo', kind: 'action' };
  if (lang === 'ta') return { id: 'act-rto', label: 'ரத்து செய்', text: 'ரத்து செய்யுங்கள்', kind: 'action' };
  return { id: 'act-rto', label: 'Cancel order', text: 'Cancel order', kind: 'action' };
}

function prepaidChip(lang: Language): QuickReplyChip {
  if (lang === 'hi') return { id: 'act-prepaid', label: 'ऑनलाइन भुगतान', text: 'ऑनलाइन भुगतान', kind: 'action' };
  if (lang === 'hinglish') return { id: 'act-prepaid', label: 'Online pay link', text: 'Online pay link bhej do', kind: 'action' };
  if (lang === 'ta') return { id: 'act-prepaid', label: 'ஆன்லைன் செலுத்து', text: 'ஆன்லைனில் செலுத்துகிறேன்', kind: 'action' };
  return { id: 'act-prepaid', label: 'Pay online (UPI)', text: 'Pay online', kind: 'action' };
}

function reattemptChip(lang: Language): QuickReplyChip {
  if (lang === 'hi') return { id: 'act-reattempt', label: 'मुझे चाहिए', text: 'मुझे चाहिए', kind: 'action' };
  if (lang === 'hinglish') return { id: 'act-reattempt', label: 'Haan chahiye', text: 'Haan chahiye', kind: 'action' };
  if (lang === 'ta') return { id: 'act-reattempt', label: 'வேண்டும்', text: 'எனக்கு வேண்டும்', kind: 'action' };
  return { id: 'act-reattempt', label: 'I want it', text: 'I want it, please deliver', kind: 'action' };
}

const STOP_CHIP: QuickReplyChip = { id: 'stop', label: 'STOP', text: 'STOP', kind: 'stop' };

export function getQuickReplies(
  conv: Pick<ConsoleConversation, 'state' | 'reason_code' | 'language' | 'takeover'> | null | undefined,
  now: Date = new Date()
): QuickReplyChip[] {
  if (!conv) return [];
  if (
    conv.takeover ||
    conv.state === 'OPTED_OUT' ||
    conv.state === 'CLOSED' ||
    conv.state === 'RESOLVED' ||
    conv.state === 'NEEDS_HUMAN' ||
    conv.state === 'WRITING'
  ) {
    return [];
  }

  const lang = conv.language;

  if (conv.state === 'AWAITING_CONFIRM') {
    return [...confirmChips(lang), STOP_CHIP];
  }

  if (conv.reason_code === 'COD_NOT_READY') {
    const firstDate = getValidIstDates(now).slice(0, 2);
    const cashLater: QuickReplyChip =
      lang === 'hi'
        ? { id: 'act-cash', label: 'कल नकद', text: 'कल नकद', kind: 'action' }
        : lang === 'hinglish'
          ? { id: 'act-cash', label: 'Kal cash ready', text: 'Kal cash ready', kind: 'action' }
          : lang === 'ta'
            ? { id: 'act-cash', label: 'நாளை அனுப்பு', text: 'நாளை அனுப்புங்கள்', kind: 'action' }
            : { id: 'act-cash', label: 'Pay cash tomorrow', text: 'Pay cash tomorrow', kind: 'action' };
    const dateExtras: QuickReplyChip[] = firstDate.map((d) => {
      const mapped = dateLabelAndText(d.offset, d.iso, d.shortLabel, lang);
      return { id: `date-${d.iso}`, label: mapped.label, text: mapped.text, kind: 'date' };
    });
    return [prepaidChip(lang), cashLater, ...dateExtras.slice(1, 2), cancelChip(lang), STOP_CHIP];
  }

  if (conv.reason_code === 'CUSTOMER_REFUSED') {
    return [reattemptChip(lang), cancelChip(lang), STOP_CHIP];
  }

  if (conv.reason_code === 'ADDRESS_ISSUE') {
    return [cancelChip(lang), STOP_CHIP];
  }

  // CUSTOMER_NOT_REACHABLE & FUTURE_DELIVERY_REQUESTED
  const dateChips: QuickReplyChip[] = getValidIstDates(now).map((d) => {
    const mapped = dateLabelAndText(d.offset, d.iso, d.shortLabel, lang);
    return { id: `date-${d.iso}`, label: mapped.label, text: mapped.text, kind: 'date' };
  });
  return [...dateChips, ...slotChips(lang), STOP_CHIP];
}
