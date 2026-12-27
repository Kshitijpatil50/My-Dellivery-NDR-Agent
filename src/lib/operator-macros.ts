import type { Language } from '../types';

export type MacroCategory = 'delivery' | 'address' | 'payment' | 'policy' | 'rto';

export interface OperatorMacro {
  id: string;
  label: string;
  category: MacroCategory;
  text: string;
}

export interface MacroTemplateVars {
  brand?: string;
  awb?: string;
}

const MACROS_BY_LANG: Record<Language, OperatorMacro[]> = {
  en: [
    {
      id: 'slot',
      label: 'Confirm slot',
      category: 'delivery',
      text: 'Hello, this is the Dellivery desk regarding your {brand} order ({awb}). Please confirm your preferred date (today to 3 days, no Sunday) and time slot (morning, afternoon, or evening) for re-attempt.',
    },
    {
      id: 'sunday',
      label: 'No Sunday',
      category: 'delivery',
      text: 'Deliveries are closed on Sundays. Please pick another date between today and the next 3 days (Mon–Sat) along with morning, afternoon, or evening.',
    },
    {
      id: 'address',
      label: 'Ask landmark',
      category: 'address',
      text: 'To complete delivery for {brand} ({awb}), please share your updated house/flat number, nearby landmark, and 6-digit pincode.',
    },
    {
      id: 'prepaid',
      label: 'Prepaid option',
      category: 'payment',
      text: 'If cash is not ready for {brand} ({awb}), you can switch this COD order to online payment (UPI). Would you like me to request a payment link?',
    },
    {
      id: 'hub',
      label: 'Hub escalation',
      category: 'delivery',
      text: 'I have escalated {brand} shipment ({awb}) to the local delivery hub for priority follow-up and will update you here shortly.',
    },
    {
      id: 'not_ordered',
      label: 'Verify order',
      category: 'rto',
      text: 'Just checking on your {brand} order ({awb}): did someone in your household place this order, or should we confirm a return to sender?',
    },
    {
      id: 'policy',
      label: 'No discount policy',
      category: 'policy',
      text: 'I am not able to offer price changes, coupons, or waivers from the delivery desk. For pricing questions, please contact {brand} directly.',
    },
    {
      id: 'rto',
      label: 'Confirm return',
      category: 'rto',
      text: 'Understood. I have logged your request to return {brand} order ({awb}) to the sender. Thank you for letting us know.',
    },
  ],
  hi: [
    {
      id: 'slot',
      label: 'स्लॉट पूछें',
      category: 'delivery',
      text: 'नमस्ते, मैं डिलीवरी डेस्क से आपके {brand} ऑर्डर ({awb}) के लिए लिख रहा हूँ। कृपया पुनः डिलीवरी के लिए तारीख (आज से 3 दिन, रविवार छोड़कर) और समय (सुबह, दोपहर या शाम) बताइए।',
    },
    {
      id: 'sunday',
      label: 'रविवार बंद',
      category: 'delivery',
      text: 'रविवार को डिलीवरी बंद रहती है। कृपया आज से अगले 3 दिनों में (सोम–शनि) कोई अन्य तारीख और समय (सुबह, दोपहर या शाम) चुनें।',
    },
    {
      id: 'address',
      label: 'पता पूछें',
      category: 'address',
      text: '{brand} ({awb}) की डिलीवरी पूरी करने के लिए कृपया अपना पूरा पता, नज़दीकी लैंडमार्क और 6 अंकों का पिनकोड साझा करें।',
    },
    {
      id: 'prepaid',
      label: 'ऑनलाइन विकल्प',
      category: 'payment',
      text: 'अगर {brand} ({awb}) के लिए नकद तैयार नहीं है, तो आप ऑनलाइन भुगतान (UPI) चुन सकते हैं। क्या मैं भुगतान लिंक भेजने का अनुरोध करूँ?',
    },
    {
      id: 'hub',
      label: 'हब एस्केलेशन',
      category: 'delivery',
      text: 'मैंने आपका {brand} ऑर्डर ({awb}) प्राथमिकता जाँच के लिए स्थानीय डिलीवरी हब को भेज दिया है। आपको यहाँ जल्द ही अपडेट मिलेगा।',
    },
    {
      id: 'not_ordered',
      label: 'ऑर्डर जाँचें',
      category: 'rto',
      text: 'आपके {brand} ऑर्डर ({awb}) की पुष्टि: क्या घर के किसी सदस्य ने यह ऑर्डर किया था, या इसे वापस भेजने की पुष्टि करें?',
    },
    {
      id: 'policy',
      label: 'नीति संदेश',
      category: 'policy',
      text: 'डिलीवरी डेस्क से कीमत में बदलाव या किसी तरह की छूट देना संभव नहीं है। कीमत से जुड़े सवाल के लिए कृपया {brand} से संपर्क करें।',
    },
    {
      id: 'rto',
      label: 'रिटर्न पुष्टि',
      category: 'rto',
      text: 'ठीक है, मैंने आपका {brand} ऑर्डर ({awb}) वापस भेजने का अनुरोध दर्ज कर लिया है। जानकारी देने के लिए धन्यवाद।',
    },
  ],
  hinglish: [
    {
      id: 'slot',
      label: 'Slot confirm',
      category: 'delivery',
      text: 'Hi, main Dellivery desk se {brand} order ({awb}) ke liye baat kar raha hoon. Please re-attempt ke liye date (aaj se 3 din, Sunday nahi) aur slot (subah, dopahar, ya shaam) confirm kar dein.',
    },
    {
      id: 'sunday',
      label: 'Sunday off',
      category: 'delivery',
      text: 'Sunday ko delivery closed rehti hai. Please aaj se 3 din (Mon–Sat) ke beech koi aur date aur slot (subah, dopahar, ya shaam) share karein.',
    },
    {
      id: 'address',
      label: 'Landmark maange',
      category: 'address',
      text: '{brand} ({awb}) deliver karne ke liye please apna house/flat no, near landmark aur 6-digit pincode share kar dein.',
    },
    {
      id: 'prepaid',
      label: 'UPI option',
      category: 'payment',
      text: 'Agar {brand} ({awb}) ke liye cash ready nahi hai toh aap online payment (UPI) choose kar sakte hain. Kya payment link request karein?',
    },
    {
      id: 'hub',
      label: 'Hub escalation',
      category: 'delivery',
      text: 'Maine aapka {brand} shipment ({awb}) priority check ke liye local delivery hub ko forward kar diya hai. Jaldi update milega.',
    },
    {
      id: 'not_ordered',
      label: 'Order verify',
      category: 'rto',
      text: 'Ek quick check {brand} order ({awb}) ke liye: kya ghar mein kisi aur ne order kiya tha, ya return confirm kar dein?',
    },
    {
      id: 'policy',
      label: 'No discount',
      category: 'policy',
      text: 'Delivery desk se price change ya koi offer dena possible nahi hai. Pricing queries ke liye please {brand} se directly contact karein.',
    },
    {
      id: 'rto',
      label: 'Return note',
      category: 'rto',
      text: 'Theek hai, maine {brand} order ({awb}) wapas bhejne ki request note kar li hai. Update dene ke liye thank you.',
    },
  ],
  ta: [
    {
      id: 'slot',
      label: 'நேரம் கேள்',
      category: 'delivery',
      text: 'வணக்கம், இது Dellivery உதவி மையம் — உங்கள் {brand} ஆர்டர் ({awb}). மறு டெலிவரிக்கு தேதி (இன்று முதல் 3 நாட்கள், ஞாயிறு தவிர) மற்றும் நேரம் (காலை, மதியம், மாலை) தெரிவிக்கவும்.',
    },
    {
      id: 'sunday',
      label: 'ஞாயிறு இல்லை',
      category: 'delivery',
      text: 'ஞாயிற்றுக்கிழமை டெலிவரி கிடையாது. இன்று முதல் 3 நாட்களுக்குள் (திங்கள்–சனி) வேறு தேதியும் நேரமும் (காலை, மதியம், மாலை) தேர்வு செய்யவும்.',
    },
    {
      id: 'address',
      label: 'முகவரி கேள்',
      category: 'address',
      text: '{brand} ({awb}) டெலிவரி செய்ய உங்கள் வீட்டு எண், அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடை பகிரவும்.',
    },
    {
      id: 'prepaid',
      label: 'ஆன்லைன் வழி',
      category: 'payment',
      text: '{brand} ({awb}) ஆர்டருக்கு ரொக்கம் தயாராக இல்லை என்றால் ஆன்லைனில் (UPI) செலுத்தலாம். கட்டண இணைப்பைக் கோரலாமா?',
    },
    {
      id: 'hub',
      label: 'ஹப் தகவல்',
      category: 'delivery',
      text: 'உங்கள் {brand} பார்சலை ({awb}) முன்னுரிமை பரிசீலனைக்காக உள்ளூர் டெலிவரி மையத்திற்கு அனுப்பியுள்ளேன். விரைவில் புதுப்பிப்பு கிடைக்கும்.',
    },
    {
      id: 'not_ordered',
      label: 'ஆர்டர் உறுதி',
      category: 'rto',
      text: 'உங்கள் {brand} ஆர்டர் ({awb}) குறித்து: வீட்டில் வேறு யாராவது ஆர்டர் செய்திருக்கிறார்களா, அல்லது திரும்ப அனுப்பலாமா?',
    },
    {
      id: 'policy',
      label: 'விலை கொள்கை',
      category: 'policy',
      text: 'டெலிவரி மையத்தால் விலை மாற்றம் அல்லது சலுகை வழங்க முடியாது. விலை தொடர்பான கேள்விகளுக்கு {brand} நிறுவனத்தை நேரடியாகத் தொடர்பு கொள்ளவும்.',
    },
    {
      id: 'rto',
      label: 'திரும்ப அனுப்பு',
      category: 'rto',
      text: 'சரி, {brand} ஆர்டரை ({awb}) திரும்ப அனுப்பும் கோரிக்கையை பதிவு செய்துள்ளேன். தெரிவித்ததற்கு நன்றி.',
    },
  ],
};

export function fillMacroTemplate(text: string, vars?: MacroTemplateVars): string {
  const brand = vars?.brand?.trim() || 'your';
  const awb = vars?.awb?.trim() || 'order';
  return text.replaceAll('{brand}', brand).replaceAll('{awb}', awb);
}

export function getOperatorMacros(language: Language, vars?: MacroTemplateVars): OperatorMacro[] {
  const list = MACROS_BY_LANG[language] || MACROS_BY_LANG.en;
  if (!vars) return list;
  return list.map((m) => ({
    ...m,
    text: fillMacroTemplate(m.text, vars),
  }));
}
