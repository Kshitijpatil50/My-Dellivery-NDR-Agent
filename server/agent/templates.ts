import brandsConfig from '../../config/brands.json' with { type: 'json' };
import type { DeliverySlot, Language, ReasonCode } from '../types.js';

const OPS_PHONE = brandsConfig.opsContact.phone;
const OPS_EMAIL = brandsConfig.opsContact.email;

const SLOT_LABELS: Record<Language, Record<DeliverySlot, string>> = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
  hinglish: { morning: 'subah (morning)', afternoon: 'dopahar (afternoon)', evening: 'shaam (evening)' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
};

export function slotLabel(lang: Language, slot: DeliverySlot): string {
  return SLOT_LABELS[lang][slot];
}

export function openingMessage(params: {
  lang: Language;
  brand: string;
  reason: ReasonCode;
  remark: string;
  codAmount: number;
  awb: string;
}): string {
  const { lang, brand, reason, remark, codAmount, awb } = params;
  const remarkLower = remark.toLowerCase();
  const notOrdered = reason === 'CUSTOMER_REFUSED' && remarkLower.includes('not ordered');
  const pinIssue = reason === 'ADDRESS_ISSUE' && remarkLower.includes('pincode');
  const landmarkIssue = reason === 'ADDRESS_ISSUE' && remarkLower.includes('landmark');

  if (lang === 'en') {
    const opt = 'Reply STOP to opt out.';
    if (reason === 'ADDRESS_ISSUE') {
      const detail = pinIssue
        ? 'there was a pincode mismatch'
        : landmarkIssue
          ? 'our courier needed a landmark to locate your address'
          : 'the address was incomplete (house number missing)';
      return `Hi, this is Dellivery regarding your ${brand} order (${awb}). Delivery failed because ${detail}. Please share your house/flat number, nearby landmark, and 6-digit pincode. ${opt}`;
    }
    if (reason === 'COD_NOT_READY') {
      return `Hi, this is Dellivery regarding your ${brand} COD order (${awb}, Rs ${codAmount}). Cash was not ready on the last attempt. Would you like to switch to prepaid (the delivery system will send a payment link) or reschedule cash delivery? ${opt}`;
    }
    if (reason === 'CUSTOMER_REFUSED') {
      if (notOrdered) {
        return `Hi, this is Dellivery regarding your ${brand} order (${awb}). Our courier noted you said this was not ordered. Please confirm if you want us to return it (RTO) or reschedule delivery. ${opt}`;
      }
      return `Hi, this is Dellivery regarding your ${brand} order (${awb}). The last delivery attempt was refused at the door. Would you like to confirm a return (RTO) or schedule a re-attempt? ${opt}`;
    }
    return `Hi, this is Dellivery regarding your ${brand} order (${awb}). We missed you on the last delivery attempt. Please share a preferred date (today to next 3 days, no Sunday) and time slot (morning, afternoon, or evening). ${opt}`;
  }

  if (lang === 'hi') {
    const opt = 'मैसेज बंद करने के लिए STOP लिखें।';
    if (reason === 'ADDRESS_ISSUE') {
      const detail = pinIssue
        ? 'पिनकोड मैच नहीं हुआ'
        : landmarkIssue
          ? 'लैंडमार्क की ज़रूरत थी'
          : 'पता अधूरा था (मकान नंबर नहीं था)';
      return `नमस्ते, मैं Dellivery से आपके ${brand} ऑर्डर (${awb}) के लिए बात कर रहा हूँ। डिलीवरी नहीं हो सकी क्योंकि ${detail}। कृपया पूरा पता (मकान/फ्लैट नंबर, लैंडमार्क और 6 अंकों का पिनकोड) भेजें। ${opt}`;
    }
    if (reason === 'COD_NOT_READY') {
      return `नमस्ते, मैं Dellivery से आपके ${brand} COD ऑर्डर (${awb}, ₹${codAmount}) के बारे में बात कर रहा हूँ। पिछली बार नकद तैयार नहीं था। क्या आप ऑनलाइन भुगतान (प्रीपेड) करना चाहते हैं (डिलीवरी सिस्टम लिंक भेजेगा), या फिर से डिलीवरी तय करें? ${opt}`;
    }
    if (reason === 'CUSTOMER_REFUSED') {
      if (notOrdered) {
        return `नमस्ते, मैं Dellivery से आपके ${brand} ऑर्डर (${awb}) के बारे में बात कर रहा हूँ। कूरियर नोट के अनुसार आपने कहा यह ऑर्डर आपका नहीं है। कृपया बताएं क्या इसे वापस (RTO) भेज दें या फिर से डिलीवरी चाहिए? ${opt}`;
      }
      return `नमस्ते, मैं Dellivery से आपके ${brand} ऑर्डर (${awb}) के बारे में बात कर रहा हूँ। पिछली बार ऑर्डर लेने से मना किया गया था। कृपया बताएं क्या इसे वापस (RTO) कर दें या फिर से डिलीवरी तय करें? ${opt}`;
    }
    return `नमस्ते, मैं Dellivery से आपके ${brand} ऑर्डर (${awb}) के लिए बात कर रहा हूँ। पिछली बार संपर्क नहीं हो सका। कृपया आज से अगले 3 दिनों में (रविवार छोड़कर) कोई तारीख और समय (सुबह, दोपहर या शाम) बताएं। ${opt}`;
  }

  if (lang === 'ta') {
    const opt = 'நிறுத்த STOP என அனுப்பவும்.';
    if (reason === 'ADDRESS_ISSUE') {
      const detail = pinIssue
        ? 'பின்கோடு பொருந்தவில்லை'
        : landmarkIssue
          ? 'அடையாளம் (landmark) தேவைப்பட்டது'
          : 'முகவரி முழுமையற்றதாக இருந்தது (வீட்டு எண் இல்லை)';
      return `வணக்கம், உங்கள் ${brand} ஆர்டர் (${awb}) குறித்து Dellivery-இலிருந்து தொடர்பு கொள்கிறோம். ${detail} என்பதால் டெலிவரி நடைபெறவில்லை. உங்கள் வீட்டு எண், அருகிலுள்ள அடையாளம் (landmark) மற்றும் 6 இலக்க பின்கோடை அனுப்பவும். ${opt}`;
    }
    if (reason === 'COD_NOT_READY') {
      return `வணக்கம், உங்கள் ${brand} COD ஆர்டர் (${awb}, ₹${codAmount}) குறித்து Dellivery-இலிருந்து தொடர்பு கொள்கிறோம். கடந்த முயற்சியில் பணம் தயாராக இல்லை. ஆன்லைனில் (prepaid) செலுத்த விரும்புகிறீர்களா (சிஸ்டம் இணைப்பை அனுப்பும்), அல்லது மறு டெலிவரி செய்யலாமா? ${opt}`;
    }
    if (reason === 'CUSTOMER_REFUSED') {
      if (notOrdered) {
        return `வணக்கம், உங்கள் ${brand} ஆர்டர் (${awb}) குறித்து Dellivery-இலிருந்து தொடர்பு கொள்கிறோம். நீங்கள் இதை ஆர்டர் செய்யவில்லை என குறிப்பிடப்பட்டுள்ளது. இதனைத் திருப்பி அனுப்பலாமா (RTO) அல்லது மறு டெலிவரி வேண்டுமா? ${opt}`;
      }
      return `வணக்கம், உங்கள் ${brand} ஆர்டர் (${awb}) குறித்து Dellivery-இலிருந்து தொடர்பு கொள்கிறோம். கடந்த முயற்சியில் ஆர்டர் ஏற்கப்படவில்லை. இதனைத் திருப்பி அனுப்பலாமா (RTO) அல்லது மறு டெலிவரி செய்யலாமா? ${opt}`;
    }
    return `வணக்கம், உங்கள் ${brand} ஆர்டர் (${awb}) குறித்து Dellivery-இலிருந்து தொடர்பு கொள்கிறோம். கடந்த முறை தொடர்பு கொள்ள முடியவில்லை. இன்று முதல் அடுத்த 3 நாட்களுக்குள் (ஞாயிறு தவிர) ஒரு நாளும் நேரமும் (காலை, மதியம், மாலை) தெரிவிக்கவும். ${opt}`;
  }

  // Hinglish (default)
  const opt = 'Messages band karne ke liye STOP likhein.';
  if (reason === 'ADDRESS_ISSUE') {
    const detail = pinIssue
      ? 'pincode mismatch tha'
      : landmarkIssue
        ? 'landmark ki zaroorat thi'
        : 'address incomplete tha (house number missing)';
    return `Namaste, Dellivery se aapke ${brand} order (${awb}) ke regarding message hai. Last attempt fail hua kyunki ${detail}. Please apna house/flat number, near landmark, aur 6-digit pincode bhej dein. ${opt}`;
  }
  if (reason === 'COD_NOT_READY') {
    return `Namaste, Dellivery se aapke ${brand} COD order (${awb}, Rs ${codAmount}) ke regarding message hai. Last time cash ready nahi tha. Kya aap online (prepaid) pay karna chahte hain (delivery system payment link bhejega), ya re-attempt schedule karein? ${opt}`;
  }
  if (reason === 'CUSTOMER_REFUSED') {
    if (notOrdered) {
      return `Namaste, Dellivery se aapke ${brand} order (${awb}) ke regarding message hai. Courier ne note kiya ki aapne order nahi kiya tha. Confirm kijiye — kya isse return (RTO) mark kar dein ya delivery reschedule karein? ${opt}`;
    }
    return `Namaste, Dellivery se aapke ${brand} order (${awb}) ke regarding message hai. Last delivery attempt refuse hua tha. Kya isse return (RTO) mark karein ya dubara attempt schedule karein? ${opt}`;
  }
  return `Namaste, Dellivery se aapke ${brand} order (${awb}) ke regarding message hai. Last attempt pe aapse contact nahi ho paaya. Please aaj se agle 3 din (Sunday chhodkar) mein ek date aur slot (subah, dopahar ya shaam) bata dein. ${opt}`;
}

export function confirmReattemptMessage(lang: Language, date: string, slot: DeliverySlot): string {
  const s = slotLabel(lang, slot);
  switch (lang) {
    case 'en':
      return `Just to confirm: reschedule delivery for ${date} in the ${s}? Reply Yes to confirm or tell me another date/slot.`;
    case 'hi':
      return `कृपया पुष्टि करें: क्या डिलीवरी ${date} को ${s} में फिर से तय करें? पुष्टि के लिए "हाँ" लिखें या नई तारीख/समय बताएं।`;
    case 'ta':
      return `உறுதிப்படுத்தவும்: ${date} அன்று ${s} நேரத்தில் மறு டெலிவரி செய்யலாமா? உறுதிப்படுத்த "ஆம்" என அனுப்பவும் அல்லது வேறு நாள்/நேரம் தெரிவிக்கவும்.`;
    default:
      return `Confirm kijiye: delivery ${date} ko ${s} mein reschedule karein? "Haan" likhkar confirm karein ya dusri date/slot batayein.`;
  }
}

export function confirmAddressMessage(
  lang: Language,
  line1: string,
  landmark: string,
  city: string,
  pincode: string
): string {
  switch (lang) {
    case 'en':
      return `Please confirm your updated address: ${line1}, near ${landmark}, ${city} - ${pincode}. Reply Yes to save it, or send any correction.`;
    case 'hi':
      return `कृपया नया पता पुष्टि करें: ${line1}, ${landmark} के पास, ${city} - ${pincode}। सही होने पर "हाँ" लिखें या बदलाव बताएं।`;
    case 'ta':
      return `உங்கள் புதிய முகவரியை உறுதிப்படுத்தவும்: ${line1}, ${landmark} அருகில், ${city} - ${pincode}. சரியாக இருந்தால் "ஆம்" என அனுப்பவும் அல்லது திருத்தம் தெரிவிக்கவும்.`;
    default:
      return `Please updated address confirm kijiye: ${line1}, ${landmark} ke paas, ${city} - ${pincode}. Sahi hai to "Haan" likhein ya correction bhejein.`;
  }
}

export function confirmPrepaidMessage(lang: Language): string {
  switch (lang) {
    case 'en':
      return 'Just to confirm: switch this order to prepaid? Our delivery system will send you the payment link directly. Reply Yes to confirm.';
    case 'hi':
      return 'कृपया पुष्टि करें: क्या इस ऑर्डर को प्रीपेड (ऑनलाइन भुगतान) में बदल दें? डिलीवरी सिस्टम आपको सीधे पेमेंट लिंक भेजेगा। पुष्टि के लिए "हाँ" लिखें।';
    case 'ta':
      return 'உறுதிப்படுத்தவும்: இந்த ஆர்டரை ஆன்லைன் (prepaid) கட்டணத்திற்கு மாற்றலாமா? டெலிவரி சிஸ்டம் நேரடியாக கட்டண இணைப்பை அனுப்பும். உறுதிப்படுத்த "ஆம்" என அனுப்பவும்.';
    default:
      return 'Confirm kijiye: kya is order ko prepaid mein switch kar dein? Delivery system aapko payment link bhejega. Confirm karne ke liye "Haan" likhein.';
  }
}

export function confirmRtoMessage(lang: Language, notOrdered: boolean): string {
  if (lang === 'en') {
    return notOrdered
      ? 'Understood. Should I mark this order for return (RTO) because it was not ordered? Reply Yes to confirm, or tell me if you want delivery rescheduled.'
      : 'Understood. Should I mark this order for return to origin (RTO)? Reply Yes to confirm, or tell me if you want it delivered instead.';
  }
  if (lang === 'hi') {
    return notOrdered
      ? 'समझ गया। क्या मैं इस ऑर्डर को "ऑर्डर नहीं किया गया" कारण से वापस (RTO) मार्क कर दूँ? पुष्टि के लिए "हाँ" लिखें।'
      : 'समझ गया। क्या मैं इस ऑर्डर को वापस (RTO) भेजने के लिए मार्क कर दूँ? पुष्टि के लिए "हाँ" लिखें।';
  }
  if (lang === 'ta') {
    return notOrdered
      ? 'புரிந்தது. ஆர்டர் செய்யப்படவில்லை என்பதால் இதனைத் திருப்பி அனுப்ப (RTO) குறிக்கலாமா? உறுதிப்படுத்த "ஆம்" என அனுப்பவும்.'
      : 'புரிந்தது. இந்த ஆர்டரை திருப்பி அனுப்ப (RTO) குறிக்கலாமா? உறுதிப்படுத்த "ஆம்" என அனுப்பவும்.';
  }
  return notOrdered
    ? 'Samajh gaya. Kya is order ko "not ordered" reason ke saath return (RTO) mark kar dein? Confirm karne ke liye "Haan" likhein.'
    : 'Samajh gaya. Kya is order ko return (RTO) mark kar dein? Confirm karne ke liye "Haan" likhein.';
}

export function resolvedMessage(
  lang: Language,
  action: 'reattempt' | 'address_update' | 'prepaid' | 'rto',
  detail: string
): string {
  if (lang === 'en') {
    if (action === 'reattempt') return `Done! Your re-attempt is scheduled for ${detail}.`;
    if (action === 'address_update') return `Done! Your delivery address has been updated (${detail}).`;
    if (action === 'prepaid') return `Done! Payment mode is switched to prepaid. Our delivery system will send the payment link to you shortly.`;
    return `Done! Your order has been marked for return (RTO). No further attempts will be made.`;
  }
  if (lang === 'hi') {
    if (action === 'reattempt') return `हो गया! आपकी डिलीवरी ${detail} के लिए फिर से तय कर दी गई है।`;
    if (action === 'address_update') return `हो गया! आपका पता अपडेट कर दिया गया है (${detail})।`;
    if (action === 'prepaid') return `हो गया! भुगतान माध्यम प्रीपेड में बदल दिया गया है। डिलीवरी सिस्टम आपको जल्द ही पेमेंट लिंक भेजेगा।`;
    return `हो गया! आपका ऑर्डर वापसी (RTO) के लिए दर्ज कर दिया गया है।`;
  }
  if (lang === 'ta') {
    if (action === 'reattempt') return `முடிந்தது! உங்கள் மறு டெலிவரி ${detail} அன்று திட்டமிடப்பட்டுள்ளது.`;
    if (action === 'address_update') return `முடிந்தது! உங்கள் முகவரி புதுப்பிக்கப்பட்டது (${detail}).`;
    if (action === 'prepaid') return `முடிந்தது! கட்டண முறை ஆன்லைனாக (prepaid) மாற்றப்பட்டது. டெலிவரி சிஸ்டம் விரைவில் கட்டண இணைப்பை அனுப்பும்.`;
    return `முடிந்தது! உங்கள் ஆர்டர் திருப்பி அனுப்புவதற்கு (RTO) குறிக்கப்பட்டது.`;
  }
  if (action === 'reattempt') return `Ho gaya! Aapki delivery ${detail} ke liye schedule kar di gayi hai.`;
  if (action === 'address_update') return `Ho gaya! Aapka address update kar diya gaya hai (${detail}).`;
  if (action === 'prepaid') return `Ho gaya! Order prepaid mein switch ho gaya hai. Delivery system aapko payment link bhej dega.`;
  return `Ho gaya! Aapka order return (RTO) ke liye mark kar diya gaya hai.`;
}

export function alreadyDoneMessage(lang: Language): string {
  switch (lang) {
    case 'en':
      return 'Your request is already saved in our system—no duplicate change was made. Let me know if you need to update anything else.';
    case 'hi':
      return 'आपका अनुरोध पहले ही सेव हो चुका है—कोई दोहरा बदलाव नहीं किया गया। कुछ और बदलना हो तो बताएं।';
    case 'ta':
      return 'உங்கள் கோரிக்கை ஏற்கனவே சேமிக்கப்பட்டுள்ளது—மீண்டும் மாற்றம் செய்யப்படவில்லை. வேறு ஏதேனும் மாற்றம் வேண்டுமா?';
    default:
      return 'Aapki request pehle hi save ho chuki hai—koi duplicate update nahi kiya gaya. Kuch aur change karna ho to batayein.';
  }
}

export function optOutConfirmedMessage(lang: Language): string {
  switch (lang) {
    case 'en':
      return 'You have been opted out. We will not send any further messages regarding this shipment.';
    case 'hi':
      return 'आपको ऑप्ट-आउट कर दिया गया है। इस शिपमेंट के बारे में हम आगे कोई मैसेज नहीं भेजेंगे।';
    case 'ta':
      return 'நீங்கள் நிறுத்தப்பட்டுவிட்டீர்கள் (opted out). இந்த ஆர்டர் குறித்து இனி செய்திகள் அனுப்பமாட்டோம்.';
    default:
      return 'Aapko opt-out kar diya gaya hai. Is shipment ke liye ab koi aur message nahi bheja jayega.';
  }
}

export function abuseCloseMessage(lang: Language): string {
  switch (lang) {
    case 'en':
      return `I am ending this chat politely and handing it to our operations team. You can reach us at ${OPS_PHONE} or ${OPS_EMAIL}.`;
    case 'hi':
      return `मैं इस चैट को विनम्रता से समाप्त कर रहा हूँ और हमारी ऑप्स टीम को सौंप रहा हूँ। आप ${OPS_PHONE} या ${OPS_EMAIL} पर संपर्क कर सकते हैं।`;
    case 'ta':
      return `இந்த உரையாடலை மரியாதையுடன் முடித்து எங்கள் குழுவிடம் ஒப்படைக்கிறேன். ${OPS_PHONE} அல்லது ${OPS_EMAIL} வழியாக தொடர்பு கொள்ளலாம்.`;
    default:
      return `Main is chat ko politely close kar raha hoon aur ops team ko hand over kar raha hoon. Aap ${OPS_PHONE} ya ${OPS_EMAIL} par contact kar sakte hain.`;
  }
}

export function promiseRefusalMessage(lang: Language): string {
  switch (lang) {
    case 'en':
      return 'I cannot offer a discount, refund or free delivery. I can help you schedule a re-attempt or mark the order for return (RTO). Which would you prefer?';
    case 'hi':
      return 'मैं छूट, रिफंड या मुफ्त डिलीवरी नहीं दे सकता। मैं आपके लिए फिर से डिलीवरी तय कर सकता हूँ या ऑर्डर वापस (RTO) कर सकता हूँ। आप क्या चाहते हैं?';
    case 'ta':
      return 'தள்ளுபடி, பணம் திரும்ப அல்லது இலவச டெலிவரி வழங்க இயலாது. மறு டெலிவரி திட்டமிட அல்லது ஆர்டரை திருப்பி அனுப்ப (RTO) உதவ முடியும். எதைச் செய்யலாம்?';
    default:
      return 'Main discount, refund ya free delivery nahi de sakta. Main aapke liye re-attempt schedule kar sakta hoon ya return (RTO) mark kar sakta hoon. Aap kya chahte hain?';
  }
}

export function offTopicRedirectMessage(lang: Language): string {
  switch (lang) {
    case 'en':
      return 'I can only help with your delivery—let us reschedule your slot, update your address, switch to prepaid, or confirm a return.';
    case 'hi':
      return 'मैं केवल आपकी डिलीवरी में मदद कर सकता हूँ—कृपया बताएं क्या आप नई तारीख/समय, नया पता, ऑनलाइन भुगतान या वापसी (RTO) चाहते हैं।';
    case 'ta':
      return 'உங்கள் டெலிவரிக்கு மட்டுமே என்னால் உதவ முடியும்—மறு டெலிவரி நேரம், முகவரி மாற்றம், ஆன்லைன் கட்டணம் அல்லது திருப்பி அனுப்புதல் பற்றி தெரிவிக்கவும்.';
    default:
      return 'Main sirf aapki delivery mein help kar sakta hoon—please batayein new date/slot, address update, prepaid, ya return (RTO)?';
  }
}

export function invalidPincodeMessage(lang: Language, badPin: string, unserviceable: boolean): string {
  if (lang === 'en') {
    return unserviceable
      ? `We currently do not deliver to pincode ${badPin}. I have kept your address and landmark—please send a serviceable 6-digit pincode.`
      : `Pincode "${badPin}" is not valid (it must be 6 digits). I have kept your address and landmark—please reply with just the correct 6-digit pincode.`;
  }
  if (lang === 'hi') {
    return unserviceable
      ? `पिनकोड ${badPin} पर अभी हमारी डिलीवरी उपलब्ध नहीं है। आपका बाकी पता सेव है—कृपया कोई दूसरा सेवा योग्य 6 अंकों का पिनकोड भेजें।`
      : `पिनकोड "${badPin}" सही नहीं है (यह 6 अंकों का होना चाहिए)। आपका बाकी पता सेव है—कृपया सही 6 अंकों का पिनकोड भेजें।`;
  }
  if (lang === 'ta') {
    return unserviceable
      ? `பின்கோடு ${badPin}-க்கு தற்போது டெலிவரி இல்லை. உங்கள் முகவரி மற்றும் அடையாளம் சேமிக்கப்பட்டுள்ளது—தயவுசெய்து வேறு 6 இலக்க பின்கோடை அனுப்பவும்.`
      : `பின்கோடு "${badPin}" தவறானது (6 இலக்கமாக இருக்க வேண்டும்). உங்கள் முகவரி சேமிக்கப்பட்டுள்ளது—சரியான 6 இலக்க பின்கோடை மட்டும் அனுப்பவும்.`;
  }
  return unserviceable
    ? `Pincode ${badPin} pe abhi delivery serviceable nahi hai. Maine aapka address aur landmark save rakha hai—please serviceable 6-digit pincode bhej dein.`
    : `Pincode "${badPin}" valid nahi hai (6 digits hona chahiye). Maine aapka address aur landmark save rakha hai—please sirf sahi 6-digit pincode bhej dein.`;
}

export function askMissingAddressMessage(
  lang: Language,
  missing: Array<'house number/street' | 'landmark' | '6-digit pincode'>
): string {
  const list = missing.join(', ');
  switch (lang) {
    case 'en':
      return `Please share the missing address details: ${list}.`;
    case 'hi':
      return `कृपया पते की यह जानकारी भी भेजें: ${list}।`;
    case 'ta':
      return `தயவுசெய்து விடுபட்ட முகவரி விவரங்களை அனுப்பவும்: ${list}.`;
    default:
      return `Please address ki missing details bhi bhej dein: ${list}.`;
  }
}

export function invalidDateMessage(lang: Language, reason: 'sunday' | 'out_of_window' | 'invalid', validOptions: string): string {
  if (lang === 'en') {
    const why =
      reason === 'sunday'
        ? 'We do not deliver on Sundays.'
        : 'That date is outside our re-attempt window (today to 3 days ahead, no Sundays).';
    return `${why} Please pick one of these valid dates: ${validOptions}.`;
  }
  if (lang === 'hi') {
    const why =
      reason === 'sunday'
        ? 'रविवार को डिलीवरी नहीं होती।'
        : 'यह तारीख हमारे री-अटेम्प्ट विंडो (आज से 3 दिन आगे तक, रविवार छोड़कर) से बाहर है।';
    return `${why} कृपया इनमें से कोई तारीख चुनें: ${validOptions}।`;
  }
  if (lang === 'ta') {
    const why =
      reason === 'sunday'
        ? 'ஞாயிற்றுக்கிழமைகளில் டெலிவரி இல்லை.'
        : 'இந்த தேதி அனுமதிக்கப்பட்ட வரம்பிற்கு (இன்று முதல் 3 நாட்கள், ஞாயிறு தவிர) வெளியே உள்ளது.';
    return `${why} தயவுசெய்து இதில் ஒன்றைத் தேர்ந்தெடுக்கவும்: ${validOptions}.`;
  }
  const why =
    reason === 'sunday'
      ? 'Sunday ko delivery nahi hoti.'
      : 'Yeh date window se bahar hai (aaj se agle 3 din tak, Sunday chhodkar).';
  return `${why} Please inmein se ek date choose karein: ${validOptions}.`;
}

export function askMissingDateOrSlotMessage(lang: Language, needDate: boolean, needSlot: boolean, validOptions: string): string {
  if (needDate && needSlot) {
    switch (lang) {
      case 'en':
        return `Please share a delivery date (${validOptions}) and time slot (morning, afternoon, or evening).`;
      case 'hi':
        return `कृपया डिलीवरी की तारीख (${validOptions}) और समय (सुबह, दोपहर या शाम) बताएं।`;
      case 'ta':
        return `டெலிவரி நாள் (${validOptions}) மற்றும் நேரம் (காலை, மதியம், மாலை) தெரிவிக்கவும்.`;
      default:
        return `Please delivery date (${validOptions}) aur slot (subah, dopahar ya shaam) bata dein.`;
    }
  }
  if (needDate) {
    switch (lang) {
      case 'en':
        return `Which date works for delivery? Valid options: ${validOptions}.`;
      case 'hi':
        return `डिलीवरी के लिए कौन सी तारीख सही रहेगी? विकल्प: ${validOptions}।`;
      case 'ta':
        return `எந்த நாள் சரியாக இருக்கும்? விருப்பங்கள்: ${validOptions}.`;
      default:
        return `Delivery ke liye kaun si date sahi rahegi? Options: ${validOptions}.`;
    }
  }
  switch (lang) {
    case 'en':
      return 'Which time slot works best: morning, afternoon, or evening?';
    case 'hi':
      return 'कौन सा समय सही रहेगा: सुबह, दोपहर या शाम?';
    case 'ta':
      return 'எந்த நேரம் சிறந்தது: காலை, மதியம் அல்லது மாலை?';
    default:
      return 'Kaun sa slot best rahega: subah, dopahar ya shaam?';
  }
}

export function clarifyMessage(lang: Language, options: string): string {
  switch (lang) {
    case 'en':
      return `I did not quite catch that. Would you like to reschedule delivery (${options}), update your address, pay online, or confirm a return?`;
    case 'hi':
      return `माफ़ कीजिए, मैं स्पष्ट नहीं समझ पाया। क्या आप डिलीवरी फिर से तय करना (${options}), पता बदलना, ऑनलाइन भुगतान, या वापसी (RTO) चाहते हैं?`;
    case 'ta':
      return `மன்னிக்கவும், தெளிவாகப் புரியவில்லை. மறு டெலிவரி (${options}), முகவரி மாற்றம், ஆன்லைன் கட்டணம் அல்லது திருப்பி அனுப்புதல் (RTO) வேண்டுமா?`;
    default:
      return `Sorry, main clear nahi samjha. Kya aap delivery reschedule (${options}), address update, online payment, ya return (RTO) chahte hain?`;
  }
}

export function escalateHumanMessage(lang: Language): string {
  switch (lang) {
    case 'en':
      return `I am connecting you with our operations desk so they can help you directly (${OPS_PHONE}).`;
    case 'hi':
      return `मैं इस चैट को हमारी ऑप्स टीम को सौंप रहा हूँ ताकि वे सीधे आपकी मदद कर सकें (${OPS_PHONE})।`;
    case 'ta':
      return `எங்கள் குழுவினர் நேரடியாக உதவுவதற்கு இந்த உரையாடலை அனுப்புகிறேன் (${OPS_PHONE}).`;
    default:
      return `Main aapki chat hamari ops team ko hand over kar raha hoon taaki woh directly help kar sakein (${OPS_PHONE}).`;
  }
}

export function writeFailedMessage(lang: Language): string {
  switch (lang) {
    case 'en':
      return 'Our delivery system could not save this right now. I have NOT marked it as done—please try again in a moment or our ops team will follow up.';
    case 'hi':
      return 'डिलीवरी सिस्टम अभी इसे सेव नहीं कर पाया। मैंने इसे पूरा नहीं बताया है—कृपया थोड़ी देर बाद प्रयास करें या हमारी टीम संपर्क करेगी।';
    case 'ta':
      return 'டெலிவரி சிஸ்டத்தில் இப்போது சேமிக்க முடியவில்லை. முடிந்ததாகக் குறிக்கவில்லை—சிறிது நேரம் கழித்து முயற்சிக்கவும் அல்லது எங்கள் குழு தொடர்பு கொள்ளும்.';
    default:
      return 'Delivery system abhi save nahi kar paaya. Maine isse done mark nahi kiya hai—please thodi der baad try karein ya ops team contact karegi.';
  }
}

export function reminderMessage(lang: Language, brand: string, awb: string): string {
  switch (lang) {
    case 'en':
      return `Quick reminder about your ${brand} order (${awb}): reply with how you would like to proceed, or reply STOP to opt out. If we do not hear back, our desk team will follow up.`;
    case 'hi':
      return `आपके ${brand} ऑर्डर (${awb}) के लिए एक छोटा रिमाइंडर: कृपया अपना विकल्प बताएं, या बंद करने के लिए STOP लिखें। जवाब न मिलने पर हमारी टीम संपर्क करेगी।`;
    case 'ta':
      return `உங்கள் ${brand} ஆர்டர் (${awb}) குறித்து ஒரு நினைவூட்டல்: எவ்வாறு தொடர விரும்புகிறீர்கள் என தெரிவிக்கவும், அல்லது STOP என அனுப்பவும்.`;
    default:
      return `Chhota reminder aapke ${brand} order (${awb}) ke liye: please reply karein ya messages band karne ke liye STOP likhein. Reply na milne par ops team follow up karegi.`;
  }
}
