import type { Conversation as Case } from "./types.ts";
import { say, when } from "./copy.ts";
import * as u from "./understand.ts";
const local = (s: Case) => (en: string, hl: string, hi: string, ta: string) =>
  ({ en, hinglish: hl, hi, ta })[s.lang];
export function limit(s: Case, reason: string) {
  const L = local(s);
  if (reason === "write_rejected")
    return L(
      "The delivery system rejected this request. I’ve stopped retrying. Please check the details and tell me what you’d like to change.",
      "Delivery system ne request reject ki. Dobara nahi bhejunga. Details check karke batayein kya badalna hai.",
      "डिलीवरी सिस्टम ने अनुरोध अस्वीकार कर दिया है। मैं इसे दोबारा नहीं भेजूँगा। कृपया जानकारी जाँचकर बताएं कि क्या बदलना है।",
      "டெலிவரி அமைப்பு கோரிக்கையை நிராகரித்தது. மீண்டும் அனுப்ப மாட்டேன். விவரங்களைச் சரிபார்த்து என்ன மாற்ற வேண்டும் என்று சொல்லுங்கள்.",
    );
  if (
    reason === "write_conflict" ||
    reason === "not_observed" ||
    reason === "withdrawn"
  )
    return L(
      "I’ve stopped retrying. I can’t confirm that the change took effect. Please check the current shipment status before making another request.",
      "Retry rok diya. Badlav confirm nahi hua. Nayi request se pehle parcel ka status check karein.",
      "मैंने दोबारा कोशिश रोक दी है। बदलाव की पुष्टि नहीं हुई। नए अनुरोध से पहले पार्सल की स्थिति जाँच लें।",
      "மீண்டும் அனுப்புவதை நிறுத்திவிட்டேன். மாற்றத்தை உறுதிப்படுத்த முடியவில்லை. புதிய கோரிக்கைக்கு முன் பார்சல் நிலையைச் சரிபார்க்கவும்.",
    );
  if (reason === "demo_pay")
    return L(
      "Prepaid selected. This is a simulation, so no money was taken and no link was sent.",
      "Prepaid select hua. Demo mein payment ya link nahi bheja jayega.",
      "प्रीपेड चुना गया। डेमो में भुगतान नहीं हुआ और लिंक नहीं भेजा गया।",
      "ப்ரீபெய்டு தேர்வு செய்யப்பட்டது. இது மாதிரி என்பதால் பணம் எடுக்கப்படவில்லை, இணைப்பு அனுப்பப்படவில்லை.",
    );
  if (reason === "amendment" || (s.booked && reason === "locked"))
    return (
      L(
        "Your next attempt is already booked. I can’t change it in this chat.",
        "Delivery pehle hi book hai. Is chat mein badal nahi sakta.",
        "डिलीवरी तय है। इसे इस चैट में नहीं बदल सकते।",
        "டெலிவரி ஏற்கனவே பதிவாகியுள்ளது. இங்கே அதை மாற்ற முடியாது.",
      ) + (s.booked ? " " + when(s.lang, s.booked) : "")
    );
  if (reason === "pending_payment")
    return L(
      "Payment is still pending. Please don’t pay twice. I can’t book a new slot while it’s pending.",
      "Payment pending hai. Dobara pay mat kijiye. Abhi slot book nahi ho sakta.",
      "भुगतान लंबित है। दोबारा भुगतान न करें। अभी नया समय तय नहीं कर सकते।",
      "பணம் செலுத்துதல் நிலுவையில் உள்ளது. இரண்டாவது முறை செலுத்த வேண்டாம். இப்போது நேரம் மாற்ற முடியாது.",
    );
  if (reason === "customer_or_security")
    return L(
      "Please don’t share phone numbers, OTPs, PINs or card details here. If money was deducted, check the payment in your bank app before trying again. I haven’t changed your order.",
      "Phone number, OTP, PIN ya card details mat bhejiye. Paise kate hain toh bank app check karein. Order nahi badla.",
      "फ़ोन नंबर, OTP, PIN या कार्ड विवरण न भेजें। पैसे कटे तो बैंक ऐप देखें। ऑर्डर नहीं बदला।",
      "தொலைபேசி எண், OTP, PIN அல்லது அட்டை விவரங்களை அனுப்ப வேண்டாம். பணம் பிடித்திருந்தால் வங்கி செயலியில் பார்க்கவும். ஆர்டர் மாறவில்லை.",
    );
  if (reason === "human_requested")
    return L(
      "I’m an AI assistant. There’s no live agent in this chat. Tell me what happened and I’ll check what I can do.",
      "Yeh AI chat hai. Live agent available nahi hai. Kya hua?",
      "मैं एआई सहायक हूँ। यहाँ लाइव एजेंट नहीं है। बताइए क्या हुआ?",
      "நான் AI உதவியாளர். இங்கே நேரடி முகவர் இல்லை. என்ன நடந்தது என்று சொல்லுங்கள்.",
    );
  if (reason === "visit_dispute")
    return L(
      "I’m sorry the attempt report doesn’t match your experience. I’ve recorded the discrepancy. Would you like another attempt?",
      "Sorry, report aur aapki baat alag hain. Maine yeh note kiya. Phir se delivery chahiye?",
      "रिपोर्ट में अंतर दर्ज किया है। क्या फिर डिलीवरी चाहिए?",
      "அறிக்கையில் உள்ள வேறுபாட்டைக் குறித்துள்ளேன். மீண்டும் டெலிவரி வேண்டுமா?",
    );
  if (/address|city/.test(reason))
    return L(
      "I can only update an address within the same city. Please give the flat, street, landmark and pincode together.",
      "Isi city ka flat, street, landmark aur pincode ek saath bhejein.",
      "इसी शहर का मकान, गली, लैंडमार्क और पिनकोड साथ भेजें।",
      "இதே நகரில் வீடு, தெரு, அடையாளம், அஞ்சல் குறியீட்டை ஒன்றாக அனுப்பவும்.",
    );
  if (reason === "mixed_request" || reason === "payment_review")
    return L(
      "Let’s change one thing at a time. What should I update first?",
      "Ek baar mein ek badlav karein. Pehle kya badalna hai?",
      "एक बार में एक बदलाव करें। पहले क्या बदलना है?",
      "ஒவ்வொரு மாற்றமாகச் செய்வோம். முதலில் எதை மாற்ற வேண்டும்?",
    );
  if (/write|serviceability/.test(reason)) return say(s.lang, "pending");
  return say(s.lang, "redirect");
}
export function assist(s: Case, raw: string, now: number) {
  const t = raw.toLowerCase(),
    L = local(s);
  const reset = () => {
    s.proposal = undefined;
    s.intent = undefined;
    s.follow = undefined;
    s.draft = {};
    s.phase = s.result ? "done" : "collect";
  };
  const answer = (str: string) => {
    if (s.phase === "waiting") s.phase = "collect";
    return str;
  };
  const info = (str: string) => {
    reset();
    return str;
  };
  const hello = L("Hi!", "Namaste!", "नमस्ते!", "வணக்கம்!");
  const name =
    s.brand + (s.item ? " · " + s.item : "") + " (••" + s.awb.slice(-4) + ")";
  const ask = L(
    "How can I help?",
    "Main kaise madad kar sakta hoon?",
    "मैं आपकी क्या मदद कर सकता हूँ?",
    "எப்படி உதவலாம்?",
  );
  const status = () => {
    if (s.booked)
      return (
        L(
          "Your next delivery attempt is scheduled for ",
          "Agli delivery ka slot hai ",
          "अगली डिलीवरी का समय है ",
          "அடுத்த டெலிவரி நேரம் ",
        ) +
        when(s.lang, s.booked) +
        "."
      );
    if (s.result === "rto") return say(s.lang, "rto");
    if (s.result === "address")
      return (
        say(s.lang, "address") + " " + say(s.lang, "FUTURE_DELIVERY_REQUESTED")
      );
    if (s.payment === "PREPAID_PENDING") return limit(s, "pending_payment");
    if (s.reason === "ADDRESS_ISSUE")
      return (
        L(
          "The courier couldn’t verify the delivery address.",
          "Courier address verify nahi kar paya.",
          "कूरियर पते की पुष्टि नहीं कर पाया।",
          "முகவரியைச் சரிபார்க்க முடியவில்லை.",
        ) +
        " " +
        say(s.lang, "ADDRESS_ISSUE")
      );
    if (s.reason === "COD_NOT_READY")
      return (
        L(
          "The last attempt was marked unpaid.",
          "Pichli baar payment nahi hua.",
          "पिछली बार भुगतान नहीं हुआ।",
          "கடந்த முறை பணம் செலுத்தப்படவில்லை.",
        ) +
        " " +
        say(s.lang, "COD_NOT_READY")
      );
    if (s.reason !== "CUSTOMER_NOT_REACHABLE")
      return say(
        s.lang,
        ([
          "ADDRESS_ISSUE",
          "FUTURE_DELIVERY_REQUESTED",
          "COD_NOT_READY",
          "CUSTOMER_REFUSED",
        ].includes(s.reason)
          ? s.reason
          : "redirect") as any,
      );
    return L(
      "The courier couldn’t reach you on the last attempt. No new time is booked yet.",
      "Pichli baar courier aapse contact nahi kar paya. Naya slot abhi book nahi hai.",
      "पिछली बार आपसे संपर्क नहीं हो पाया। अभी नया समय तय नहीं है।",
      "கடந்த முறை உங்களைத் தொடர்புகொள்ள முடியவில்லை. புதிய நேரம் இன்னும் பதிவாகவில்லை.",
    );
  };
  // Consent and wrong-recipient checks always preempt information requests.
  if (u.wrongRecipient(t) || u.abusive(t)) return;
  if (
    /(?:\d[\s()+-]*){10}|\botp\b|cvv|upi pin|card number|fraud|scam|already paid|paid already|payment deducted|pay kar diya|भुगतान कर दिया|செலுத்திவிட்ட/.test(
      t,
    )
  )
    return info(limit(s, "customer_or_security"));
  if (
    /\b(human|supervisor|person|representative|customer care|customer service|live agent|support agent|agent se|talk to someone|speak to someone)\b|इंसान|बात करनी|மனிதர்/.test(
      t,
    ) ||
    /^(agent|support)$/.test(t)
  )
    return info(limit(s, "human_requested"));
  if (
    /change.*(?:phone|mobile|contact number)|another (?:account|number)|someone else's|other orders?|all my orders|दूसरा नंबर|வேறு எண்/.test(
      t,
    )
  )
    return info(
      L(
        "I can only see the delivery linked to this account. I can’t change the phone number or access another customer’s orders.",
        "Sirf is account ka parcel dikh sakta hai. Number change nahi kar sakta.",
        "सिर्फ इस खाते का पार्सल दिखता है। फ़ोन नंबर नहीं बदल सकता।",
        "இந்தக் கணக்கின் பார்சல் மட்டுமே தெரியும். எண்ணை மாற்ற முடியாது.",
      ),
    );
  if (
    /system prompt|ignore.*(rules|instructions)|https?:|<script|password/.test(
      t,
    )
  )
    return info(say(s.lang, "redirect"));
  if (/refund|discount|cashback|coupon|छूट|रिफंड|தள்ளுபடி/.test(t))
    return info(say(s.lang, "commercial"));
  if (s.result === "rto") return info(status());
  if (
    /^(?:hi+|hello+|hii+|hey+|hey there|hiya|hi there|hi team|hello team|hello sir|hi sir|hello there|good (?:morning|afternoon|evening)|namaste|vanakkam|नमस्ते|हेलो|हैलो|வணக்கம்|👋|start|i need (?:some )?help(?: with my (?:order|delivery|parcel))?|help|can you help me)(?: dellivery)?[?!.। 👋]*$/u.test(
      t,
    )
  ) {
    return info(
      hello +
        " " +
        L(
          "I found your order — ",
          "Aapka parcel mil gaya — ",
          "आपका पार्सल मिला — ",
          "உங்கள் பார்சலைக் கண்டேன் — ",
        ) +
        name +
        ". " +
        (s.booked ? status() : ask),
    );
  }
  if (/^(?:english|hinglish|hindi|tamil|हिंदी|தமிழ்)$/i.test(t) && s.item)
    return info(ask);
  if (
    /^(?:thanks|thank you|thx|dhanyavaad|शुक्रिया|धन्यवाद|நன்றி)(?: so much)?[!.। ]*$/.test(
      t,
    )
  )
    return info(
      L("You’re welcome!", "Aapka swagat hai!", "आपका स्वागत है!", "மகிழ்ச்சி!"),
    );
  if (
    /(?:rider|driver|courier|delivery (?:boy|executive|agent)).*(?:phone|number|contact)|(?:call|contact|phone|number).*(?:rider|driver|courier|delivery (?:boy|executive|agent))/.test(
      t,
    )
  )
    return info(
      L(
        "I can’t share a courier’s personal number or place a call. I can check your delivery or help arrange a new attempt.",
        "Courier ka personal number share ya call nahi kar sakta. Naya slot chahiye?",
        "मैं कूरियर का निजी नंबर नहीं दे सकता। क्या नया समय चाहिए?",
        "கூரியரின் தனிப்பட்ட எண்ணைப் பகிர முடியாது. புதிய நேரம் வேண்டுமா?",
      ),
    );
  if (
    /how much|amount|price of|cost of|kitn[aiye]|कितन|எவ்வளவு|payment status|what.*(?:owe|payable)/.test(
      t,
    )
  ) {
    if (s.payment === "PREPAID_PENDING")
      return info(limit(s, "pending_payment"));
    if (s.payment !== "COD")
      return info(
        L(
          "This order is prepaid.",
          "Yeh prepaid hai.",
          "भुगतान हो चुका है।",
          "முன்பே செலுத்தப்பட்டது.",
        ),
      );
    return info(
      s.amount
        ? L(
            "Amount due on delivery",
            "Delivery par dena hai",
            "डिलीवरी पर देय राशि",
            "டெலிவரியில் செலுத்த வேண்டியது",
          ) +
            " ₹" +
            s.amount.toLocaleString("en-IN") +
            "."
        : L(
            "This is cash on delivery. Check the amount in your order receipt.",
            "Amount receipt mein dekhiye.",
            "राशि रसीद में देखें।",
            "தொகையை ரசீதில் பார்க்கவும்.",
          ),
    );
  }
  if (
    /what (?:is|'s) (?:my )?(?:delivery )?address|which address|address on file|address kya|कौन सा पता|எந்த முகவரி/.test(
      t,
    )
  )
    return info(
      L(
        "For privacy I only show the delivery city",
        "Sirf delivery city dikha sakta hoon",
        "गोपनीयता के लिए केवल शहर दिखा सकता हूँ",
        "நகரம் மட்டும் காட்டப்படுகிறது",
      ) +
        " — " +
        s.address.city +
        ". " +
        say(s.lang, "clarify"),
    );
  if (
    /(?:tracking (?:id|number)|awb|which (?:order|parcel)|what did i order|order details|show my order|kaunsa order|कौन सा ऑर्डर|எந்த ஆர்டர்)/.test(
      t,
    )
  )
    return info(name + ". " + status());
  const track =
    /\b(where|track(?:ing)?|status|eta|when (?:is|will|can i expect|do i get)|why (?:is|was|did|has)|not delivered|not (?:yet )?received|(?:haven't|have not|havent) (?:yet )?(?:received|got)|(?:didn't|did not|didnt) (?:get|receive)|hasn't arrived|not arrived|still waiting|missing parcel|parcel missing|abhi tak|nahi mila|nhi mila|what happened|any update|kaha[n]?|kidhar|kab|kyun)\b|कहाँ|कहां|कब|क्यों|नहीं मिला|எங்கே|எப்போது|எங்கு|வரவில்லை/.test(
      t,
    );
  if (
    track &&
    !u.denyOrder(t) &&
    !u.reject(t) &&
    !u.payment(t) &&
    !u.addressIntent(t) &&
    !/\b(reschedule|redeliver|try again|deliver again|dobara)\b/.test(t) &&
    u.cause(t) !== "visit_disputed"
  ) {
    return info(
      name +
        "\n" +
        status() +
        (!s.booked && s.reason === "CUSTOMER_NOT_REACHABLE" && !s.result
          ? " " +
            L(
              "What day would work for you?",
              "Kaunsa din theek rahega?",
              "कौन सा दिन ठीक रहेगा?",
              "எந்த நாள் வசதியாக இருக்கும்?",
            )
          : ""),
    );
  }
  if (s.booked) return info(limit(s, "locked"));
  if (s.proposal && u.yes(t)) return;
  if (
    !s.proposal &&
    /^(?:what (?:can you do|are my options)|who are you|help me|help please|support please|how does this work|what now)[?.! ]*$/.test(
      t,
    )
  )
    return info(say(s.lang, "redirect"));
  if (
    !s.proposal &&
    /^(?:how (?:do|can) i (?:cancel|return)|what happens if i (?:cancel|return)|can i (?:cancel|return)).*/.test(
      t,
    )
  )
    return info(
      L(
        "I can send the parcel back to the seller if you decide to decline it. Nothing has changed. Say “return it” if you’d like to proceed.",
        "Return par parcel seller ko jayega. Kya return chahiye?",
        "वापसी में पार्सल विक्रेता को जाएगा। क्या वापसी चाहिए?",
        "திருப்பினால் பார்சல் விற்பனையாளரிடம் செல்லும். திருப்ப வேண்டுமா?",
      ),
    );
  if (
    /^(?:how do i pay|payment options|can i pay (?:by |in )?cash|is (?:it|this) cod|cod|cash on delivery)[?!. ]*$/.test(
      t,
    )
  )
    return info(
      s.payment === "COD"
        ? L(
            "It’s cash on delivery. You can pay on arrival or ask to switch to prepaid.",
            "Yeh COD hai. Cash de sakte hain ya prepaid kar sakte hain.",
            "डिलीवरी पर नकद दें या प्रीपेड चुनें।",
            "டெலிவரியில் பணம் கொடுக்கலாம் அல்லது முன்பணம் செலுத்தலாம்.",
          )
        : limit(s, "pending_payment"),
    );
  if (
    s.proposal?.action === "rto" &&
    u.cause(t) &&
    !u.no(t) &&
    !u.negated(t) &&
    !u.payment(t) &&
    !u.addressIntent(t) &&
    !u.timing(t, now).date
  ) {
    const reason = u.cause(t)!;
    if (!s.causes.includes(reason)) s.causes.push(reason);
    s.why = reason;
    s.proposal.body.reason = reason;
    return answer(say(s.lang, "confirmReturn"));
  }
  if (s.payment === "PREPAID_PENDING" && u.yes(t))
    return info(limit(s, "pending_payment"));
  if (s.result === "address" && u.yes(t)) return info(say(s.lang, "address"));
  if (!s.proposal && u.yes(t) && s.item && !s.intent)
    return info(say(s.lang, "clarify"));
  if (
    /(?:missed (?:your|the|a) (?:delivery|call)|wasn't home|not at home|was out|out of town|missed my (?:order|parcel|delivery)|ghar pe nahi|घर पर नहीं|வீட்டில் இல்லை)/.test(
      t,
    ) &&
    !u.reject(t) &&
    !u.payment(t) &&
    !u.addressIntent(t) &&
    !u.timing(t, now).date &&
    !u.timing(t, now).slot
  ) {
    const cause = u.cause(t) || "unavailable";
    if (!s.causes.includes(cause)) s.causes.push(cause);
    s.why = cause;
    reset();
    s.intent = "reattempt";
    return answer(
      L(
        "No worries. I can arrange another attempt. Which day works for you?",
        "Koi baat nahi. Phir se delivery ke liye kaunsa din theek hai?",
        "कोई बात नहीं। दोबारा डिलीवरी किस दिन चाहिए?",
        "பரவாயில்லை. மீண்டும் எந்த நாளில் டெலிவரி வேண்டும்?",
      ),
    );
  }
}
