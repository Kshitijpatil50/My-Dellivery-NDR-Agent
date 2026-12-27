/**
 * Multilingual opt-out (STOP / unsubscribe) detector.
 * Explicitly avoids false positives inside addresses like "near bus stop" or "auto stop".
 */

const ADDRESS_STOP_PHRASE =
  /\b(?:bus|auto|rickshaw|taxi|train|metro|tram|truck|fuel|pit|tea|coffee|milk|rest|water|check)\s+stop\b/gi;

const NON_OPT_OUT_CONTEXT =
  /\b(?:flat|house|plot|sector|lane|road|street|apartment|nagar|colony|landmark|near|opposite|opp|pincode|pin\s*code)\b|ke\s+paas|के\s+पास|பின்கோடு|அருகில்/i;

const OPT_OUT_PATTERNS: RegExp[] = [
  /^\s*stop\s*[!.।]*\s*$/i,
  /\bstop\s+(?:messaging|messages|texting|sending|contacting|sms|whatsapp|please|bhejna|mat|karo|now)\b/i,
  /\b(?:unsubscribe|opt\s*-?\s*out|do\s+not\s+(?:message|contact|text|send)|don'?t\s+(?:message|contact|text|send))\b/i,
  /\b(?:message|msg|sms)\s+(?:band\s+karo|mat\s+bhejo|mat\s+karo|rok\s+do|nahi\s+chahiye)\b/i,
  /\bbhejna\s+band\s+karo\b/i,
  /\bband\s+karo\s+(?:message|msg|sms)\b/i,
  // Hindi (Devanagari)
  /(?:मैसेज|संदेश|मेसेज)\s*(?:बंद\s*करो|बंद\s*करें|मत\s*भेजो|मत\s*भेजिए|रोक\s*दो)/,
  /^(?:\s*(?:स्टॉप|बंद\s*करो|बंद\s*करें)\s*[!.।]*\s*)$/,
  // Tamil
  /(?:நிறுத்து|நிறுத்துங்கள்|செய்தி\s*அனுப்ப\s*வேண்டாம்|மெசேஜ்\s*அனுப்ப\s*வேண்டாம்|வேண்டாம்\s*நிறுத்து)/,
  /^\s*நிறுத்து(?:ங்கள்)?\s*[!.।]*\s*$/,
];

export function isOptOutMessage(rawText: string): boolean {
  const text = rawText.trim();
  if (!text) return false;

  // Strip known landmark phrases like "bus stop" before checking for standalone "stop"
  const scrubbed = text.replace(ADDRESS_STOP_PHRASE, '').trim();

  // Check strong explicit opt-out phrases even if combined with abuse or extra words
  for (const re of OPT_OUT_PATTERNS) {
    if (re.test(scrubbed)) {
      return true;
    }
  }

  // Standalone "stop" word ONLY when message does NOT look like an address
  if (/\bstop\b/i.test(scrubbed) && !NON_OPT_OUT_CONTEXT.test(text)) {
    const words = scrubbed.split(/\s+/).filter(Boolean);
    if (words.length <= 3) return true;
  }

  return false;
}
