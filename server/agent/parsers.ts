import type { DeliverySlot, Language, ReasonCode } from '../types.js';
import { addDaysToIst, resolveWeekdayToOffset } from './dates.js';

export function detectInitialLanguage(
  preferredLanguage: 'hi' | 'ta' | 'en' | null | undefined,
  city: string
): Language {
  if (preferredLanguage === 'hi' || preferredLanguage === 'ta' || preferredLanguage === 'en') {
    return preferredLanguage;
  }
  const lowerCity = city.toLowerCase();
  if (lowerCity.includes('chennai') || lowerCity.includes('coimbatore')) {
    return 'ta';
  }
  return 'hinglish';
}

export function detectMessageLanguage(text: string, fallback: Language): Language {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (
    /\b(?:haan|han|nahi|nahin|kal|parso|subah|dopahar|shaam|sham|bhaiya|karo|bhej|chahiye|galat|hai|hoon|abhi|kya|ke\s+paas|band|pagal|bekaar|mat|wapas|le\s+jao|toh|lunga|phir|accha|batao|kaun|jeeta|aaj|ghar|tha|theek|sahi|dimaag|khao|pata)\b|\bmain\s+(?:ghar|nahi|kal|aaj|hoon|hun|busy|office|bahar)\b/i.test(
      text
    )
  ) {
    return 'hinglish';
  }
  return fallback;
}

const ABUSE_PATTERNS: RegExp[] = [
  /\b(?:useless\s+idiots?|idiots?|stupid\s+(?:people|company|bot)|go\s+to\s+hell|worst\s+company|shut\s+up|bloody\s+(?:fools?|scam)|bastards?|fuck(?:ing|\s+off)?|morons?|scammers?|fraudsters?|nonsense\s+people)\b/i,
  /\b(?:pagal\s+ho\s+kya|bekaar\s+ho|bekar\s+ho|dimaag\s+mat\s+khao|dimag\s+mat\s+khao|ullu|kamine|harami|bakwas\s+band|tameez\s+nahi|chutiya|madarchod|bhenchod|gawar|fudu)\b/i,
  // Hindi (Devanagari)
  /(?:बेकार\s*हो|पागल\s*हो|परेशान\s*मत\s*करो|बकवास|दिमाग\s*मत\s*खाओ|गधे|नालायक|बदतमीज़|बेवकूफ)/,
  // Tamil
  /(?:பயனற்றவர்கள்|தொல்லை\s*செய்யாதீர்கள்|முட்டாள்|கேவலமான|தொந்தரவு\s*செய்யாதீர்கள்|நாய்|பைத்தியம்)/,
];

export function isAbusiveMessage(text: string): boolean {
  return ABUSE_PATTERNS.some((re) => re.test(text));
}

const PROMISE_DEMAND_PATTERNS: RegExp[] = [
  /\b(?:discount|refund|cashback|coupon|promo\s*code|free\s+delivery|free\s+shipping|waive\s+(?:fee|charge)|%\s*off|price\s+drop|cheaper|reduce\s+price)\b/i,
  /\b(?:chhoot|chut|kam\s+karo\s+price|paisa\s+wapas|pehle\s+refund|free\s+mein)\b/i,
  // Hindi
  /(?:छूट|डिस्काउंट|रिफंड|कैशबैक|मुफ़्त\s*डिलीवरी|मुफ्त\s*डिलीवरी|पैसे\s*वापस|कम\s*करो)/,
  // Tamil
  /(?:தள்ளுபடி|டிஸ்கவுண்ட்|பணம்\s*திரும்ப|ரீஃபண்ட்|இலவச\s*டெலிவரி)/,
];

export function isPromiseDemand(text: string): boolean {
  return PROMISE_DEMAND_PATTERNS.some((re) => re.test(text));
}

const OFF_TOPIC_PATTERNS: RegExp[] = [
  /\b(?:cricket|match|score|ipl|won\s+the\s+match|recommend\s+a\s+(?:good\s+)?phone|weather|joke|movie|song|recipe|news|politics|stock\s+market|kaun\s+jeeta|accha\s+phone\s+batao)\b/i,
  /(?:मैच\s*कौन\s*जीता|क्रिकेट|स्कोर|मौसम|जोक|गाना)/,
  /(?:மேட்ச்\s*யார்\s*ஜெயித்தார்|கிரிக்கெட்|ஸ்கோர்|வானிலை|நல்ல\s*போன்)/,
];

export function isOffTopicMessage(text: string): boolean {
  return OFF_TOPIC_PATTERNS.some((re) => re.test(text));
}

const CLEAR_YES_PATTERNS: RegExp[] = [
  /^\s*(?:yes|yep|yeah|yup|ok|okay|sure|confirm|confirmed|correct|right|proceed|go\s+ahead|fine|done|please\s+do|yes,?\s*(?:correct|confirm|confirmed|please|go\s+ahead|proceed|confirm\s+please|please\s+confirm))\s*[!.।]*\s*$/i,
  /^\s*(?:haan|han|ha|haan\s*ji|ji\s*haan|ji\s*confirm|confirm\s*kar\s*do|haan,?\s*(?:confirm|confirm\s*kar\s*do|sahi\s*hai|theek\s*hai|thik\s*hai|kar\s*do|ok|okay|bilkul)|han,?\s*(?:confirm|sahi\s*hai|kar\s*do)|sahi\s*hai|theek\s*hai|thik\s*hai|confirm\s*hai|bilkul|kar\s*do|ok\s*hai)\s*[!.।]*\s*$/i,
  /^\s*(?:हाँ|हां|जी\s*हाँ|सही\s*है|हाँ,?\s*(?:सही\s*है|कन्फर्म|ठीक\s*है|कर\s*दीजिए|कर\s*दो)|ठीक\s*है|कन्फर्म|कर\s*दीजिए|बिल्कुल)\s*[!.।]*\s*$/,
  /^\s*(?:ஆம்|சரி|ஆம்,?\s*(?:சரி|உறுதி)|ஓகே|உறுதி|சரிதான்)\s*[!.।]*\s*$/,
];

const CLEAR_NO_PATTERNS: RegExp[] = [
  /^\s*(?:no|nope|nah|wrong|incorrect|wait|cancel|stop\s+wait|not\s+correct|don'?t|change\s+it)\s*[!.।]*\s*$/i,
  /^\s*(?:nahi|nahin|galat|galat\s*hai|nahi\s*sahi|ruko|change\s*karo|badal\s*do)\s*[!.।]*\s*$/i,
  /^\s*(?:नहीं|नही|गलत|गलत\s*है|रुकिए|बदल\s*दीजिए)\s*[!.।]*\s*$/,
  /^\s*(?:இல்லை|தவறு|வேண்டாம்|மாற்றுங்கள்)\s*[!.।]*\s*$/,
];

export function detectYesNo(text: string): 'yes' | 'no' | null {
  const trimmed = text.trim();
  if (CLEAR_YES_PATTERNS.some((re) => re.test(trimmed))) return 'yes';
  if (CLEAR_NO_PATTERNS.some((re) => re.test(trimmed))) return 'no';
  return null;
}

export function detectNegativeCorrection(text: string): boolean {
  return /^(?:no|nope|nahi|nahin|wait|sorry|actually|instead|not|नहीं|மன்னிக்கவும்)\b/i.test(text.trim());
}

export function detectSlot(text: string): DeliverySlot | null {
  // Tamil
  if (/காலை/.test(text)) return 'morning';
  if (/மதியம்/.test(text)) return 'afternoon';
  if (/மாலை|இரவு/.test(text)) return 'evening';
  // Hindi (Devanagari)
  if (/सुबह|सवेरे/.test(text)) return 'morning';
  if (/दोपहर/.test(text)) return 'afternoon';
  if (/शाम|सांय|संध्या/.test(text)) return 'evening';
  // English + Hinglish (with common typos); require digits before am/pm so "I am" never matches morning
  if (/\b(?:morning|mrng|mornin|morn|subah|suba|subha|savere|9\s*-?\s*12|\d{1,2}(?::\d{2})?\s*am)\b/i.test(text)) {
    return 'morning';
  }
  if (/\b(?:afternoon|aftrnoon|after\s*noon|dopahar|dopahr|dophar|noon|12\s*-?\s*4|12\s*pm|[1-3](?::\d{2})?\s*pm)\b/i.test(text)) {
    return 'afternoon';
  }
  if (/\b(?:evening|evng|evenin|eve|shaam|sham|shaamm|raat|4\s*-?\s*8|[4-8](?::\d{2})?\s*pm)\b/i.test(text)) {
    return 'evening';
  }
  return null;
}

export interface ParsedDateSignal {
  isoDate: string | null;
  dayOffset: number | null;
  weekdayName: string | null;
  isNextWeek: boolean;
}

const WEEKDAY_PATTERNS: Array<{ day: number; re: RegExp; name: string }> = [
  { day: 0, name: 'Sunday', re: /\b(?:sunday|sun|ravivar|ravivaar|itvaar|itwar)\b|रविवार|இஞாயிறு|ஞாயிறு|ஞாயிற்றுக்கிழமை/i },
  { day: 1, name: 'Monday', re: /\b(?:monday|mon|somwar|somvaar)\b|सोमवार|திங்கள்|திங்கட்கிழமை/i },
  { day: 2, name: 'Tuesday', re: /\b(?:tuesday|tue|tues|mangalwar|mangalvaar)\b|मंगलवार|செவ்வாய்|செவ்வாய்க்கிழமை/i },
  { day: 3, name: 'Wednesday', re: /\b(?:wednesday|wed|budhwar|budhvaar)\b|बुधवार|புதன்|புதன்கிழமை/i },
  { day: 4, name: 'Thursday', re: /\b(?:thursday|thu|thur|thurs|guruwar|guruvaar|brihaspativar)\b|गुरुवार|வியாழன்|வியாழக்கிழமை/i },
  { day: 5, name: 'Friday', re: /\b(?:friday|fri|shukrawar|shukravaar)\b|शुक्रवार|வெள்ளி|வெள்ளிக்கிழமை/i },
  { day: 6, name: 'Saturday', re: /\b(?:saturday|sat|shaniwar|shanivaar)\b|शनिवार|சனி|சனிக்கிழமை/i },
];

export function extractDateSignal(text: string, now: Date): ParsedDateSignal {
  // Check explicit YYYY-MM-DD
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch) {
    return { isoDate: isoMatch[1], dayOffset: null, weekdayName: null, isNextWeek: false };
  }

  // Check "next week" / far-future phrasing
  if (
    /\b(?:next\s+week|agle\s+hafte|agle\s+week|next\s+month|agle\s+mahine)\b/i.test(text) ||
    /अगले\s*हफ्ते|अगले\s*सप्ताह|அடுத்த\s*வாரம்/.test(text)
  ) {
    return {
      isoDate: addDaysToIst(now, 7).iso,
      dayOffset: 7,
      weekdayName: null,
      isNextWeek: true,
    };
  }

  // Match day-after-tomorrow BEFORE tomorrow! Crucial for Tamil (நாளை மறுநாள் contains நாளை)
  if (
    /நாளை\s*மறுநாள்/.test(text) ||
    /परसों|परसो/.test(text) ||
    /\b(?:day\s+after\s+tomorrow|day\s+after\s+tmrw|day\s+after\s+tommorow|parso|parson|parsoon)\b/i.test(text)
  ) {
    return {
      isoDate: addDaysToIst(now, 2).iso,
      dayOffset: 2,
      weekdayName: null,
      isNextWeek: false,
    };
  }

  // Match tomorrow unless immediately negated (e.g. "tomorrow nahi, Sunday ko")
  const tomorrowNegated =
    /\b(?:not\s+tomorrow|tomorrow\s+(?:nahi|nahin|not)|kal\s+(?:nahi|nahin))\b/i.test(text);
  if (
    !tomorrowNegated &&
    (/நாளை/.test(text) ||
      /कल/.test(text) ||
      /\b(?:tomorrow|tommorow|tomorow|tmrw|tmr|kal|kl)\b/i.test(text))
  ) {
    return {
      isoDate: addDaysToIst(now, 1).iso,
      dayOffset: 1,
      weekdayName: null,
      isNextWeek: false,
    };
  }

  // Match weekdays
  for (const wp of WEEKDAY_PATTERNS) {
    if (wp.re.test(text)) {
      const offset = resolveWeekdayToOffset(wp.day, now);
      return {
        isoDate: addDaysToIst(now, offset).iso,
        dayOffset: offset,
        weekdayName: wp.name,
        isNextWeek: false,
      };
    }
  }

  // Match today ONLY when paired with delivery-like context (not "score today" / "aaj match")
  if (
    !isOffTopicMessage(text) &&
    (/இன்று/.test(text) || /आज/.test(text) || /\b(?:today|aaj)\b/i.test(text))
  ) {
    return {
      isoDate: addDaysToIst(now, 0).iso,
      dayOffset: 0,
      weekdayName: null,
      isNextWeek: false,
    };
  }

  return { isoDate: null, dayOffset: null, weekdayName: null, isNextWeek: false };
}

export interface ParsedAddress {
  line1: string | null;
  landmark: string | null;
  pincode: string | null;
  hasAnyField: boolean;
}

const LEAD_IN_PATTERNS: RegExp[] = [
  /^.*?\bthe\s+address\s+is\s+wrong\.?\s*it\s+is\s*/i,
  /^.*?\bhouse\s+no\.?\s*(?:is\s+)?missing\.?\s*full\s+address\s*[:\-]?\s*/i,
  /^.*?\baddress\s+galat\s+hai\.?\s*/i,
  /^.*?\bghar\s+ka\s+number\s+missing\s+tha\.?\s*/i,
  /^.*?\b(?:new|full|correct|updated|my)\s+address(?:\s+is)?\s*[:\-]\s*/i,
  /^.*?\bmera\s+address\s*[:\-]?\s*/i,
  /^.*?पता\s*गलत\s*है[।.,!]?\s*/,
  /^.*?घर\s*का\s*नंबर\s*(?:नहीं\s*था|मिसिंग\s*था)[।.,!]?\s*/,
  /^.*?முகவரி\s*தவறு[।.,!]?\s*/,
  /^.*?வீட்டு\s*எண்\s*இல்லை[।.,!]?\s*/,
];

function cleanTrailingPunctuation(s: string): string {
  return s.replace(/^[\s,.:;\-]+|[\s,.:;\-।]+$/g, '').trim();
}

export function extractPincodeToken(text: string): string | null {
  // Prefer explicit pincode/pin label (captures 5-digit invalid pins too!)
  const labeled = /(?:pincode|pin\s*code|pin|पिनकोड|पिन|பின்கோடு)\s*(?:is|hai|:|-)?\s*(\d{4,7})\b/i.exec(text);
  if (labeled) return labeled[1];

  // Otherwise grab a standalone 6-digit number
  const six = /\b([1-9]\d{5})\b/.exec(text);
  if (six) return six[1];

  // Or a standalone 5-digit number (for rejection of bad pincodes), ignoring currency/order/OTP labels
  const five = /\b(\d{5})\b/.exec(text);
  if (five) {
    const before = text.slice(Math.max(0, five.index - 16), five.index);
    if (!/(?:rs\.?|inr|₹|amount|order|otp|code|id|cod)\s*(?:is|hai|:|-)?\s*$/i.test(before)) {
      return five[1];
    }
  }

  return null;
}

export function isPincodeOnlyCorrection(text: string): string | null {
  const trimmed = text.trim();
  const pin = extractPincodeToken(trimmed);
  if (!pin) return null;
  // Short correction turn without street keywords
  const hasStreetWord = /\b(?:flat|house|plot|sector|lane|road|street|nagar|colony|apartments?|extension|cross|near|landmark)\b|के\s*पास|அருகில்/i.test(
    trimmed
  );
  if (!hasStreetWord && trimmed.length <= 45) {
    return pin;
  }
  return null;
}

export function parseAddress(text: string): ParsedAddress {
  let body = text.trim();

  // Strip known lead-in prefixes
  for (const re of LEAD_IN_PATTERNS) {
    if (re.test(body)) {
      body = body.replace(re, '').trim();
      break;
    }
  }

  // Strip trailing phone/call notes so phone numbers never pollute line1 or block landmark extraction
  body = body
    .replace(/[,.;\s]*(?:call|ph\.?|phone|mob\.?|mobile|contact|reach\s+me\s+at)\s*(?:me\s*)?(?:on|at|:|-)?\s*(?:\+?91[\s-]?)?[6-9]\d{9}\b.*$/i, '')
    .replace(/[,.;\s]*(?:\+?91[\s-]?)?[6-9]\d{9}\b\s*$/i, '')
    .trim();

  // Extract pincode first and remove pincode tail (even if followed by trailing punctuation/notes)
  const pincode = extractPincodeToken(body);
  let withoutPin = body;
  if (pincode) {
    withoutPin = withoutPin
      .replace(new RegExp(`[,\\s।]*(?:pincode|pin\\s*code|pin|पिनकोड|पिन|பின்கோடு)?\\s*(?:is|hai|:|-)?\\s*${pincode}\\s*(?:hai|है)?[\\s,.।]*$`, 'i'), '')
      .replace(new RegExp(`(?:pincode|pin\\s*code|pin|पिनकोड|पिन|பின்கோடு)\\s*(?:is|hai|:|-)?\\s*${pincode}\\b`, 'i'), '')
      .replace(new RegExp(`[,\\s।]+${pincode}\\b[\\s,.।]*`), '')
      .trim();
  }
  withoutPin = cleanTrailingPunctuation(withoutPin);

  let line1: string | null = null;
  let landmark: string | null = null;

  // Pattern A: ", near <landmark>" or ", landmark <landmark>"
  const prefixLandmarkMatch =
    /^(.*?),\s*(?:near|opp\.?|opposite|behind|beside|landmark(?:\s+is)?)\s*[:\-]?\s*([^,]+)$/i.exec(withoutPin);
  // Pattern B: ", <landmark> ke paas" / ", <landmark> के पास" / ", <landmark> அருகில்"
  const suffixLandmarkMatch =
    /^(.*?),\s*([^,]+?)\s*(?:ke\s+paas|ke\s+pas|ke\s+samne|के\s*पास|के\s*सामने|அருகில்|அருகே|பக்கத்தில்)$/i.exec(withoutPin);

  if (prefixLandmarkMatch) {
    line1 = cleanTrailingPunctuation(prefixLandmarkMatch[1]);
    landmark = cleanTrailingPunctuation(prefixLandmarkMatch[2]);
  } else if (suffixLandmarkMatch) {
    line1 = cleanTrailingPunctuation(suffixLandmarkMatch[1]);
    landmark = cleanTrailingPunctuation(suffixLandmarkMatch[2]);
  } else {
    // Fallback: free-form address without explicit landmark delimiter
    if (withoutPin.length >= 6 && /\d/.test(withoutPin)) {
      line1 = withoutPin;
    } else if (
      /^(?:near|landmark|opp\.?|opposite|behind)\s+/i.test(withoutPin) ||
      /(?:ke\s+paas|के\s*पास|அருகில்)$/i.test(withoutPin)
    ) {
      landmark = cleanTrailingPunctuation(
        withoutPin
          .replace(/^(?:near|landmark(?:\s+is)?|opp\.?|opposite|behind)\s*[:\-]?\s*/i, '')
          .replace(/\s*(?:ke\s+paas|ke\s+pas|के\s*पास|அருகில்|அருகே)$/i, '')
      );
    } else if (withoutPin.length >= 4 && !/^(?:yes|no|ok|haan|nahi|ஆம்|हाँ)$/i.test(withoutPin)) {
      // Only treat as line1 if it looks like an address phrase
      if (/,|\b(?:flat|house|plot|sector|lane|road|street|nagar|colony|apt|apartment)\b/i.test(withoutPin)) {
        line1 = withoutPin;
      }
    }
  }

  return {
    line1: line1 && line1.length > 0 ? line1 : null,
    landmark: landmark && landmark.length > 0 ? landmark : null,
    pincode,
    hasAnyField: Boolean(line1 || landmark || pincode),
  };
}

export type DetectedIntent =
  | 'prepaid'
  | 'cash_later'
  | 'rto'
  | 'reattempt'
  | 'address_update'
  | 'off_topic'
  | 'unknown';

export function detectIntent(text: string, _reasonCode?: ReasonCode): DetectedIntent {
  // Check off-topic first if no delivery intent words
  if (isOffTopicMessage(text)) {
    return 'off_topic';
  }

  // Prepaid / online payment
  if (
    /\b(?:upi|online\s+pay|pay\s+online|prepaid|payment\s+link|gpay|phonepe|paytm|card\s+se|link\s+bhej|pay\s+now|online\s+bhej)\b/i.test(
      text
    ) ||
    /ऑनलाइन\s*भुगतान|यूपीआई|लिंक\s*भेज/.test(text) ||
    /ஆன்லைனில்|ஆன்லைன்|யுபிஐ/.test(text)
  ) {
    return 'prepaid';
  }

  // Cash later -> treat as reattempt
  if (
    /\b(?:cash\s+later|pay\s+cash\s+(?:tomorrow|later|on)|cash\s+ready\s+kal|kal\s+cash)\b/i.test(text) ||
    /कल\s*नकद|बाद\s*में\s*कैश/.test(text)
  ) {
    return 'cash_later';
  }

  // RTO / refusal / not ordered
  if (
    /\b(?:never\s+ordered|didn'?t\s+order|did\s+not\s+order|not\s+ordered|cancel\s+it|cancel\s+karo|cancel\s+order|don'?t\s+want\s+it|return\s+it|send\s+it\s+back|rto|order\s+hi\s+nahi\s+kiya|nahi\s+chahiye|nahin\s+chahiye|wapas\s+le\s+jao|wapas\s+bhej|refuse)\b/i.test(
      text
    ) ||
    /ऑर्डर\s*नहीं\s*किया|अब\s*नहीं\s*चाहिए|वापस\s*ले\s*जाइए|रद्द\s*कीजिए|वापस\s*भेज/.test(text) ||
    /ஆர்டர்\s*செய்யவில்லை|இனி\s*வேண்டாம்|திருப்பி\s*அனுப்புங்கள்|ரத்து\s*செய்யுங்கள்/.test(text)
  ) {
    return 'rto';
  }

  // Address update
  if (
    /\b(?:address|pata|house\s+no|flat\s+\d|pincode|wrong\s+address|landmark)\b/i.test(text) ||
    /पता|पिनकोड|मकान/.test(text) ||
    /முகவரி|பின்கோடு/.test(text)
  ) {
    return 'address_update';
  }

  // Reattempt intent
  if (
    /\b(?:deliver|reattempt|reschedule|come\s+(?:tomorrow|day\s+after|on)|bhej\s+do|aa\s+jao|aa\s+jaiye|want\s+it|haan\s+chahiye|missed\s+the\s+call|travelling|phone\s+band)\b/i.test(
      text
    ) ||
    /भेज\s*दीजिए|आ\s*जाइए|चाहिए|फ़ोन\s*बंद/.test(text) ||
    /வாருங்கள்|அனுப்புங்கள்|வேண்டும்/.test(text)
  ) {
    return 'reattempt';
  }

  return 'unknown';
}

export function isNotOrderedRemark(text: string): boolean {
  return (
    /\b(?:never\s+ordered|not\s+ordered|didn'?t\s+order|order\s+hi\s+nahi\s+kiya)\b/i.test(text) ||
    /ऑर्डर\s*नहीं\s*किया/.test(text) ||
    /ஆர்டர்\s*செய்யவில்லை/.test(text)
  );
}
