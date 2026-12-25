import type { Language, Conversation, Fields } from "./types.ts";

const messages = {
  CUSTOMER_NOT_REACHABLE: [
    "We missed you. Would you still like the parcel? Which day and slot suit you?",
    "Aapse contact nahi ho paya. Parcel chahiye toh kaunsa din aur slot theek rahega?",
    "आपसे संपर्क नहीं हो पाया। पार्सल चाहिए तो कौन सा दिन और समय ठीक रहेगा?",
    "உங்களைத் தொடர்புகொள்ள முடியவில்லை. பார்சல் வேண்டுமா? எந்த நாள், நேரம் வசதியாக இருக்கும்?",
  ],
  ADDRESS_ISSUE: [
    "Please share your house or flat number, street, landmark and six-digit pincode so we can correct the address.",
    "Sahi address ke liye ghar ka number, gali, landmark aur 6 digit ka pincode bhejiye.",
    "पता सुधारने के लिए मकान नंबर, गली, पास की पहचान और छह अंकों का पिनकोड भेजें।",
    "முகவரியைத் திருத்த வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம் மற்றும் ஆறு இலக்க அஞ்சல் குறியீட்டை அனுப்பவும்.",
  ],
  FUTURE_DELIVERY_REQUESTED: [
    "Which day and slot would you prefer for another delivery attempt?",
    "Dobara delivery ke liye kaunsa din aur slot chahiye?",
    "दोबारा डिलीवरी के लिए कौन सा दिन और समय चाहिए?",
    "மீண்டும் டெலிவரி செய்ய எந்த நாள், நேரம் வசதியாக இருக்கும்?",
  ],
  COD_NOT_READY: [
    "Would you prefer an online payment link or another day to pay cash?",
    "Online payment link chahiye ya kisi aur din cash denge?",
    "ऑनलाइन भुगतान का लिंक चाहिए या किसी और दिन नकद देंगे?",
    "ஆன்லைனில் பணம் செலுத்த இணைப்பு வேண்டுமா அல்லது வேறு நாளில் பணமாகச் செலுத்த விரும்புகிறீர்களா?",
  ],
  CUSTOMER_REFUSED: [
    "Do you still want the parcel, or should it go back to the sender?",
    "Parcel abhi bhi chahiye ya sender ko wapas bhejein?",
    "पार्सल अभी भी चाहिए या भेजने वाले को वापस करें?",
    "பார்சல் இன்னும் வேண்டுமா அல்லது அனுப்பியவருக்குத் திருப்பி அனுப்பலாமா?",
  ],
  intro: [
    "I'm Dellivery’s automated delivery assistant.",
    "Main Dellivery ka automated delivery assistant hoon.",
    "मैं Dellivery का स्वचालित डिलीवरी सहायक हूँ।",
    "நான் Dellivery-யின் தானியங்கி டெலிவரி உதவியாளர்.",
  ],
  stopHint: [
    "Reply STOP to opt out.",
    "Messages band karne ke liye STOP likhein.",
    "संदेश रोकने के लिए STOP लिखें।",
    "செய்திகளை நிறுத்த STOP என அனுப்பவும்.",
  ],
  stop: [
    "Messages stopped.",
    "Messages band kar diye hain.",
    "संदेश बंद कर दिए गए हैं।",
    "செய்திகள் நிறுத்தப்பட்டன.",
  ],
  abuse: [
    "I’m sorry this has been frustrating. I’ll close this chat now.",
    "Pareshani ke liye maaf kijiye. Chat ab band ho rahi hai.",
    "परेशानी के लिए खेद है। यह चैट अब बंद हो रही है।",
    "சிரமத்திற்கு மன்னிக்கவும். இந்த உரையாடல் இப்போது முடிகிறது.",
  ],
  wrong: [
    "Sorry for contacting you. We'll stop this conversation.",
    "Maaf kijiye, hum ye chat band kar rahe hain.",
    "क्षमा करें, यह बातचीत यहीं बंद करते हैं।",
    "மன்னிக்கவும், இந்த உரையாடலை இத்துடன் முடிக்கிறோம்.",
  ],
  commercial: [
    "I can't offer a refund, discount or free delivery. Would you prefer another delivery attempt or a return?",
    "Refund, discount ya free delivery ka vaada nahi kar sakta. Dobara delivery ya return chahiye?",
    "मैं रिफंड, छूट या मुफ़्त डिलीवरी का वादा नहीं कर सकता। दोबारा डिलीवरी चाहिए या वापसी?",
    "பணம் திரும்பக் கிடைக்கும் என்றோ, தள்ளுபடி அல்லது இலவச டெலிவரி என்றோ உறுதி தர முடியாது. மீண்டும் டெலிவரி வேண்டுமா அல்லது திருப்பி அனுப்பலாமா?",
  ],
  redirect: [
    "I can help with your delivery. Do you need a new slot, an address correction or a return?",
    "Main delivery mein madad kar sakta hoon. Naya slot, address change ya return chahiye?",
    "मैं डिलीवरी में मदद कर सकता हूँ। नया समय, पता सुधार या वापसी चाहिए?",
    "டெலிவரிக்கு உதவ முடியும். புதிய நேரம், முகவரி மாற்றம் அல்லது திருப்பி அனுப்புதல் வேண்டுமா?",
  ],
  clarify: [
    "What would you like to change about this delivery?",
    "Delivery mein kya badalna hai?",
    "डिलीवरी में क्या बदलना है?",
    "டெலிவரியில் எதை மாற்ற விரும்புகிறீர்கள்?",
  ],
  deny: [
    "Could someone else have ordered it, or do you want to return it?",
    "Kya ghar mein kisi aur ne order kiya tha, ya aap return chahte hain?",
    "क्या घर में किसी और ने ऑर्डर किया था या आप वापस करना चाहते हैं?",
    "வீட்டில் வேறு யாராவது ஆர்டர் செய்திருக்கலாமா அல்லது திருப்பி அனுப்ப வேண்டுமா?",
  ],
  dates: [
    "Please choose a delivery date",
    "Delivery ki date chuniye",
    "कृपया तारीख चुनें",
    "டெலிவரி தேதியைத் தேர்வு செய்யவும்",
  ],
  invalid: [
    "That date isn't available. We offer today through three days ahead, except Sundays.",
    "Yeh date available nahi hai. Aaj se 3 din aage tak, Sunday ke alawa.",
    "यह तारीख उपलब्ध नहीं है। आज से अगले तीन दिन तक, रविवार छोड़कर।",
    "அந்த தேதி கிடைக்கவில்லை. இன்று முதல் மூன்று நாட்களுக்குள், ஞாயிறு தவிர தேர்வு செய்யவும்.",
  ],
  slot: [
    "Which slot works? Morning, afternoon or evening? Exact times aren't guaranteed.",
    "Subah, dopahar ya shaam? Exact time ki guarantee nahi hai.",
    "सुबह, दोपहर या शाम? सटीक समय की गारंटी नहीं है।",
    "காலை, மதியம் அல்லது மாலை? சரியான நேரத்திற்கு உத்தரவாதம் இல்லை.",
  ],
  morning: ["morning", "subah", "सुबह", "காலை"],
  afternoon: ["afternoon", "dopahar", "दोपहर", "மதியம்"],
  evening: ["evening", "shaam", "शाम", "மாலை"],
  confirmDate: [
    "Schedule another delivery attempt for",
    "Dobara delivery ka slot confirm karein",
    "क्या दोबारा डिलीवरी का समय तय करें",
    "மீண்டும் டெலிவரி செய்ய இந்த நேரத்தை உறுதி செய்யலாமா",
  ],
  confirmAddress: [
    "Update the delivery address to",
    "Kya yeh address update karein",
    "क्या यह पता दर्ज करें",
    "இந்த முகவரியைப் பதிவு செய்யலாமா",
  ],
  demoPay: [
    "Switch this sample order to prepaid? No payment will be taken.",
    "Demo order prepaid karein? Paise nahi katenge.",
    "डेमो ऑर्डर को प्रीपेड करें? पैसे नहीं कटेंगे।",
    "மாதிரி ஆர்டரை முன்பணம் முறைக்கு மாற்றலாமா? பணம் எடுக்கப்படாது.",
  ],
  confirmPay: [
    "Switch from cash to prepaid and have Dellivery send a payment link? Never share an OTP or UPI PIN.",
    "Cash se prepaid par switch karke Dellivery ka payment link bhejein? OTP ya UPI PIN share na karein.",
    "नकद की जगह ऑनलाइन भुगतान के लिए Dellivery का लिंक भेजें? OTP या UPI पिन न बताएं।",
    "பணத்திற்குப் பதிலாக ஆன்லைன் கட்டணத்திற்கு Dellivery இணைப்பை அனுப்பலாமா? OTP அல்லது UPI PIN பகிர வேண்டாம்.",
  ],
  optionalReason: [
    "If you’d like, tell me why first. You can also just say yes or no.",
    "Chahein toh wajah bhi bata sakte hain, jaise deri, duplicate order ya keemat. Sirf haan ya nahi bhi theek hai.",
    "चाहें तो वजह भी बता सकते हैं, जैसे देरी, दोहरा ऑर्डर या कीमत। सिर्फ़ हाँ या नहीं कहना भी ठीक है।",
    "விரும்பினால் தாமதம், இரட்டை ஆர்டர் அல்லது விலை போன்ற காரணத்தையும் கூறலாம். ஆம் அல்லது இல்லை மட்டும் போதும்.",
  ],
  confirmReturn: [
    "Please confirm. Should I return this parcel to the sender?",
    "Kya main parcel sender ko wapas bhejne ki pushti karun?",
    "क्या मैं पार्सल भेजने वाले को वापस भेजने की पुष्टि कर दूँ?",
    "பார்சலை அனுப்பியவருக்குத் திருப்பி அனுப்புவதை உறுதி செய்யலாமா?",
  ],
  pin: [
    "Please send just the correct six-digit postal code.",
    "Sirf sahi 6 digit ka pincode bhejiye.",
    "कृपया केवल सही छह अंकों का पिनकोड भेजें।",
    "சரியான ஆறு இலக்க அஞ்சல் குறியீட்டை மட்டும் அனுப்பவும்.",
  ],
  unserved: [
    "We can't deliver to that pincode. Is there another address in the same city?",
    "Is pincode par delivery nahi hoti. Isi city mein doosra address hai?",
    "इस पिनकोड पर डिलीवरी नहीं होती। इसी शहर में कोई दूसरा पता है?",
    "இந்த அஞ்சல் குறியீட்டில் டெலிவரி இல்லை. இதே நகரில் வேறு முகவரி இருக்கிறதா?",
  ],
  line: [
    "Please send the house or flat number and street or area.",
    "Ghar ya flat number aur gali ya area bhejiye.",
    "मकान या फ्लैट नंबर और गली या इलाका भेजें।",
    "வீட்டு எண் மற்றும் தெரு அல்லது பகுதியை அனுப்பவும்.",
  ],
  landmark: [
    "What's a nearby landmark?",
    "Paas ka landmark bataiye.",
    "पास की कोई पहचान बताएं।",
    "அருகிலுள்ள அடையாளத்தைக் கூறவும்.",
  ],
  reattempt: [
    "Delivery re-attempt scheduled",
    "Delivery ka agla attempt schedule ho gaya",
    "दोबारा डिलीवरी तय हो गई",
    "மீண்டும் டெலிவரி செய்ய நேரம் பதிவு செய்யப்பட்டது",
  ],
  address: [
    "Your delivery address has been updated.",
    "Delivery address update ho gaya hai.",
    "डिलीवरी का पता बदल दिया गया है।",
    "முகவரி புதுப்பிக்கப்பட்டது.",
  ],
  rto: [
    "Return to sender confirmed. Thank you for letting us know.",
    "Return confirm ho gaya hai. Batane ke liye dhanyavaad.",
    "वापसी की पुष्टि हो गई है। जानकारी के लिए धन्यवाद।",
    "திருப்பி அனுப்புவது உறுதி செய்யப்பட்டது. நன்றி.",
  ],
  "payment-mode": [
    "Dellivery has issued the payment link. Payment is still pending.",
    "Dellivery ne payment link bhej diya hai. Payment abhi pending hai.",
    "Dellivery ने भुगतान लिंक भेज दिया है। भुगतान अभी बाकी है।",
    "Dellivery கட்டண இணைப்பை அனுப்பியுள்ளது. பணம் செலுத்துவது இன்னும் நிலுவையில் உள்ளது.",
  ],
  pending: [
    "I couldn't verify the change yet. Please don't submit it again.",
    "Change abhi verify nahi hua. Dobara request na bhejein.",
    "बदलाव की पुष्टि अभी नहीं हुई। कृपया दोबारा अनुरोध न भेजें।",
    "மாற்றம் இன்னும் உறுதியாகவில்லை. மீண்டும் அனுப்ப வேண்டாம்.",
  ],
  reminder: [
    "One reminder about your delivery. Do you still need help?",
    "Delivery ke liye ek reminder. Abhi bhi madad chahiye?",
    "डिलीवरी के बारे में एक याद दिलाना था। क्या अभी मदद चाहिए?",
    "டெலிவரி பற்றிய நினைவூட்டல். இன்னும் உதவி வேண்டுமா?",
  ],
};
export type CopyKey = keyof typeof messages;
export function say(l: Language, k: CopyKey) {
  return messages[k][{ en: 0, hinglish: 1, hi: 2, ta: 3 }[l]];
}
export function opener(l: Language, reason: string, unknown: boolean) {
  const key =
    Object.hasOwn(messages, reason) && /^[A-Z_]+$/.test(reason)
      ? (reason as CopyKey)
      : "redirect";
  return [
    say(l, "intro"),
    say(l, key),
    unknown ? "English / हिंदी / Hinglish / தமிழ்" : "",
    say(l, "stopHint"),
  ]
    .filter(Boolean)
    .join(" ");
}
export function when(l: Language, b: Fields) {
  const date = new Intl.DateTimeFormat(
    { en: "en-IN", hi: "hi-IN", ta: "ta-IN", hinglish: "en-IN" }[l],
    {
      weekday: "short",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    },
  ).format(new Date(b.date));
  return date + ", " + say(l, b.slot as "morning" | "afternoon" | "evening");
}
