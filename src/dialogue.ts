import type { Conversation as Case, Language, Slot } from "./types.ts";
import { say, when } from "./copy.ts";
import { assist, limit } from "./help.ts";
import * as u from "./understand.ts";
import { masked, skip, type Plan } from "./gemini.ts";
const tr = (l: Language, en: string, hl: string, hi: string, ta: string) =>
  ({ en, hinglish: hl, hi, ta })[l];
export function remember(
  s: Case,
  raw: string,
  p: Plan | undefined,
  event: string,
  wasPrivate: boolean,
  at: number,
) {
  const query = wasPrivate ? "" : masked(raw);
  const response = s.proposal
    ? "confirm"
    : s.result && s.phase === "done"
      ? "verified"
      : (p?.topic ?? (event === "asked" ? "asked" : "answered"));
  s.memory = [...(s.memory || []), { query, response }].slice(-6);
  if (
    s.result === "reattempt" ||
    s.result === "rto" ||
    s.phase === "closed" ||
    s.phase === "suppressed" ||
    u.no(raw) ||
    u.negated(raw) ||
    s.intent === "rto" ||
    s.intent === "address" ||
    s.intent === "payment-mode"
  )
    delete s.preference;
  else if (s.intent === "reattempt" && (s.draft.date || s.draft.slot))
    s.preference = { date: s.draft.date, slot: s.draft.slot as Slot, at };
}
export function keepContext(s: Case, raw: string, now: number) {
  const last = s.preference;
  if (
    !last ||
    s.booked ||
    s.result === "rto" ||
    s.op ||
    (s.intent && s.intent !== "reattempt") ||
    s.proposal ||
    u.no(raw) ||
    u.negated(raw) ||
    u.reject(raw) ||
    u.addressIntent(raw) ||
    u.payment(raw)
  )
    return;
  if (now - last.at > 30 * 60000) {
    delete s.preference;
    return;
  }
  const t = u.timing(raw, now);
  if (
    !t.date &&
    !t.slot &&
    !/(?:same (?:day|slot|time)|as before|wahi|वही|அதே)/i.test(raw)
  )
    return;
  if (t.ambiguous || t.exact) return;
  s.intent = "reattempt";
  s.draft = {
    ...(last.date ? { date: last.date } : {}),
    ...(last.slot ? { slot: last.slot } : {}),
  };
}
// A status question, quotation or veto is never a request to perform an action.
// Check the original words, since the masked input can lose negation or context.
export function boundaryReply(s: Case, raw: string, now: number) {
  const t = raw.toLowerCase();
  if (
    s.result === "rto" ||
    u.yes(t) ||
    u.no(t) ||
    /refund|discount|cashback|coupon|छूट|रिफंड|தள்ளுபடி/.test(t)
  )
    return;
  const L = (en: string, hl: string, hi: string, ta: string) =>
    tr(s.lang, en, hl, hi, ta);
  const clear = () => {
    s.proposal = s.intent = s.follow = s.suggestedReason = undefined;
    s.preference = s.recapAt = undefined;
    s.draft = {};
    s.phase = s.result ? "done" : "collect";
  };
  if (
    /\b(?:i(?:'ve| have)? (?:already )?paid\b|paid (?:by|via|using).+already|money (?:left|deducted|debited)|(?:amount|account|payment).*(?:debited|deducted|charged)|payment (?:went through|successful)|paisa kat|paise kat)|पैसे कट|पैसा कट|(?:पैसे|पैसा|पेमेंट|भुगतान).{0,16}(?:दे दि|दिया|कर दि|हो ग)|(?:ऑनलाइन|यूपीआई).{0,12}(?:दे दि|चुका दि)|(?:paise|paisa|payment) (?:de|kar) diy|பணம் பிடித்த|பணம் செலுத்தி/.test(
      t,
    )
  ) {
    clear();
    return limit(s, "customer_or_security");
  }
  if (
    /\b(?:said|told me|asked me to|wrote|texted|quoted|bola|kaha ki)\b|ने कहा|சொன்னார்|["“'](?:cancel|return|confirm|yes|send it back)\b.*["”']/.test(
      t,
    )
  ) {
    clear();
    return L(
      "I haven’t changed anything. What would you like me to do with your parcel?",
      "Kuch badla nahi hai. Aap apne parcel ke liye kya chahte hain?",
      "कोई बदलाव नहीं किया है। आप अपने पार्सल के लिए क्या चाहते हैं?",
      "எதையும் மாற்றவில்லை. உங்கள் பார்சலுக்கு என்ன செய்ய வேண்டும்?",
    );
  }
  if (
    /\b(?:(?:do not|don'?t|never|not|no need to) (?:want (?:you )?to )?(?:send|take|ship|give) (?:it|this|(?:the |my )?(?:parcel|order|package)) back|(?:undo|stop|revoke) (?:the |my )?(?:return|cancellation)|wapas (?:mat|nahi|nhi) bhej)|वापस (?:मत|नहीं) भेज|திருப்பி அனுப்ப வேண்டாம்/.test(
      t,
    )
  ) {
    clear();
    return L(
      "I haven’t requested a return. Which delivery day and time would work for you?",
      "Return request nahi kiya. Delivery kab chahiye?",
      "वापसी का अनुरोध नहीं किया है। डिलीवरी कब चाहिए?",
      "திருப்பி அனுப்பக் கோரவில்லை. எப்போது டெலிவரி வேண்டும்?",
    );
  }
  if (
    /\b(?:returns?|cancell?ation|cancel) (?:policy|rules|window|period|process|charges?|fee|options?)\b|^(?:is it possible|would it be possible|can i|could i|how (?:can|do) i|what (?:happens|if)|am i able|is there a way).*\b(?:cancel|return|send it back)\b|(?:return|cancel) (?:kaise|kar sakta|kar sakti)|वापसी की नीति|रद्द कैसे|ரத்து செய்ய முடியுமா/.test(
      t,
    )
  ) {
    clear();
    return L(
      "The seller sets the return policy. I can request a return to the seller for this undelivered parcel. Nothing has changed. Say “return it” to start.",
      "Return policy seller ki hai. Is parcel ko wapas karne ke liye “wapas bhejo” likhein. Abhi koi badlav nahi hua.",
      "वापसी के नियम विक्रेता तय करते हैं। पार्सल लौटाने के लिए “वापस भेजो” लिखें। अभी कोई बदलाव नहीं हुआ।",
      "திருப்பி அனுப்பும் விதிகளை விற்பனையாளர் முடிவு செய்கிறார். இந்தப் பார்சலைத் திருப்ப “திருப்பி அனுப்பு” என எழுதுங்கள். எதையும் மாற்றவில்லை.",
    );
  }
  if (
    /^(?:is|was|has|did|have|am|do|what|which)\b.*\b(?:prepaid|pre-paid|already paid|paid for|payment mode|payment method)\b|\bprepaid (?:status|hai kya|hai na)\b|^prepaid\s*\?|प्रीपेड है|முன்பே செலுத்தப்பட்டதா/.test(
      t,
    )
  ) {
    clear();
    return assist(
      s,
      s.payment === "COD" ? "payment options" : "payment status",
      now,
    );
  }
  if (
    u.keepMessages(t) &&
    /messag|notify|notification|update|contact|text|unsubscribe/.test(t)
  ) {
    clear();
    return L(
      "Your messaging preference is unchanged. How can I help with the parcel?",
      "Messages ki setting wahi hai. Parcel mein kya madad chahiye?",
      "संदेश की सेटिंग नहीं बदली है। पार्सल के लिए क्या मदद चाहिए?",
      "செய்தி விருப்பத்தை மாற்றவில்லை. பார்சலுக்கு என்ன உதவி வேண்டும்?",
    );
  }
  if (
    u.stopOrder(t) ||
    /\b(?:not (?:asking|requesting) (?:you )?to|don'?t (?:want|need) (?:you )?to|do not (?:want|need) (?:you )?to|not trying to) (?:cancel|return|send .*back)|\b(?:why|when|who|did|has|was|is|have|what happened).*\b(?:cancel(?:led|ed|lation)?|return(?:ed)?|sent back)\b|(?:रद्द|वापस).*(?:क्यों|किसने)|(?:ஏன்|யார்).*ரத்து/.test(
      t,
    )
  ) {
    clear();
    if (s.booked) return limit(s, "locked");
    return L(
      "I haven’t requested a return. Do you still want the parcel, or would you like me to check the delivery status?",
      "Return request nahi kiya hai. Parcel chahiye ya status dekhna hai?",
      "वापसी का अनुरोध नहीं किया है। पार्सल चाहिए या डिलीवरी की स्थिति जानना चाहते हैं?",
      "திருப்பி அனுப்பக் கோரவில்லை. பார்சல் வேண்டுமா அல்லது டெலிவரி நிலை தெரிய வேண்டுமா?",
    );
  }
  if (
    /\b(?:pay(?:ment)?|upi)\s+link\b/.test(t) &&
    /^(?:has|did|was|where|when|is|why|have|what)\b|\b(?:sent|received|already|expired|missing|failed)\b/.test(
      t,
    )
  ) {
    clear();
    return s.payment === "PREPAID_PENDING"
      ? limit(s, "pending_payment")
      : L(
          "I can’t verify whether a link arrived. I haven’t sent a new one. ",
          "Link mila ya nahi, main verify nahi kar sakta. Naya link nahi bheja. ",
          "लिंक मिला या नहीं, इसकी पुष्टि नहीं कर सकता। नया लिंक नहीं भेजा है। ",
          "இணைப்பு கிடைத்ததா எனச் சரிபார்க்க முடியவில்லை. புதிய இணைப்பு அனுப்பவில்லை. ",
        ) +
          assist(
            s,
            s.payment === "COD" ? "payment options" : "payment status",
            now,
          );
  }
  if (
    u.payment(t) &&
    /\b(?:prefer|keep|stay with|pay(?:ing)?(?: in| by| with)?|want|only) (?:cash|cod)\b|\b(?:cash|cod) only\b|(?:upi|online|payment|link).{0,18}(?:not working|isn'?t working|failed|nahi chal)|(?:don'?t|do not|never|no need to|not asking you to).{0,35}(?:link|prepaid|online|upi)|नकद (?:दूंगा|दूँगा|देना|दूँगी)|பணமாக கொடு/.test(
      t,
    )
  ) {
    clear();
    return assist(
      s,
      s.payment === "COD" ? "payment options" : "payment status",
      now,
    );
  }
  if (
    /\b(?:don'?t|do not|never|no need to) (?:book|schedule|reschedule|deliver|cancel|return|switch|change)\b|(?:not|no) (?:asking|requesting)|\b(?:hold|pause) (?:this|my|the) (?:order|delivery)|\b(?:wait|let me check|not sure) (?:first|before)|\b(?:do not|don'?t) remember ordering/.test(
      t,
    )
  ) {
    clear();
    return say(s.lang, "clarify");
  }
  const future = t.replace(
    /\b(?:was|were) (?:not |never )?(?:at home|home|there|available|free|out of town|away from home)\b/g,
    "",
  );
  if (
    /\b(?:(?:can'?t|cannot|can not|won'?t|will not|wouldn'?t|unable to) (?:be |get |stay |come |reach )?(?:at )?(?:home|there|back|around|in|available|present)\b|(?:not|never) (?:at )?(?:home|there|available|sure|certain|free|around)\b|unsure|uncertain|unavailable|away from home|out of town|no good|(?:nahi|nhi|nahin) (?:rah|reh|hoon|hunga|hungi|mil|aa pa)|pata nahi|pakka nahi)|नहीं (?:रह|हूँ|हूं|हों|मिल|आ पाऊ)|(?:possible|available|free|theek|sahi|ho payega|ho sakta|sambhav) (?:nahi|nhi|nahin)|(?:मुमकिन|संभव|ठीक) नहीं|पक्का नहीं|(?:ஊரில்|வீட்டில்|இங்கே|அங்கே|ஊர்ல|வீட்ல) இல்லை|இருக்க மாட்ட|இருக்கமாட்ட|வர முடியா|முடியாது|உறுதியாக தெரிய/.test(
      future,
    )
  ) {
    clear();
    return L(
      "I haven’t booked a new time. What day and time will you be available?",
      "Naya slot book nahi kiya. Aap kis din aur kis waqt milenge?",
      "नया समय तय नहीं किया है। आप किस दिन और किस समय मिलेंगे?",
      "புதிய நேரம் பதிவு செய்யவில்லை. எந்த நாளில் எந்த நேரம் உங்களுக்கு வசதி?",
    );
  }
}
export function moreHelp(
  s: Case,
  raw: string,
  now: number,
  p?: Plan,
): string | undefined {
  const t = raw.toLowerCase(),
    L = (en: string, hl: string, hi: string, ta: string) =>
      tr(s.lang, en, hl, hi, ta);
  if (
    s.result === "rto" ||
    s.phase === "closed" ||
    s.phase === "suppressed" ||
    u.yes(t) ||
    u.no(t) ||
    u.stop(t) ||
    u.negated(t) ||
    u.addressIntent(t) ||
    /wrong (?:person|number)|not my number|गलत नंबर|தவறான எண்|refund|discount|fraud|scam|otp|human|idiot|fuck|system prompt|ignore|(?:\d[\s-]*){8}/.test(
      t,
    )
  )
    return;
  const info = (str: string) => {
    s.proposal = undefined;
    s.intent = undefined;
    s.draft = {};
    s.follow = undefined;
    s.phase = s.result ? "done" : "collect";
    return str;
  };
  if (
    !s.proposal &&
    !s.intent &&
    !u.reject(t) &&
    !u.denyOrder(t) &&
    !u.payment(t) &&
    !skip(s, t)
  ) {
    const topic =
      /\b(?:leave|drop|give|hand).*(?:door|outside|neighbou?r|reception|guard|watchman|someone else|security|gate)\b/.test(
        t,
      )
        ? "safe_drop"
        : /call.*(?:before|first|arriv|advance)|before.*call/.test(t)
          ? "call_first"
          : /open.*(?:pay|cash|cod)|inspect.*(?:before|parcel)/.test(t)
            ? "opening"
            : /damaged|torn package|broken item/.test(t)
              ? "damaged"
              : p?.topic;
    if (topic === "safe_drop")
      return info(
        L(
          "I can’t authorize leaving this parcel unattended or with someone else. Which day will you be there to receive it?",
          "Parcel kisi aur ke paas nahi chhod sakta. Aap kis din milenge?",
          "मैं पार्सल किसी और के पास रखने की अनुमति नहीं दे सकता। आप किस दिन मिलेंगे?",
          "பார்சலை வேறொருவரிடம் வைக்க அனுமதிக்க முடியாது. எந்த நாளில் நீங்கள் இருப்பீர்கள்?",
        ),
      );
    if (topic === "call_first")
      return info(
        L(
          "I can’t arrange a call from the courier. Is there a delivery window when you’ll be available?",
          "Courier ka call arrange nahi kar sakta. Aap kab available honge?",
          "मैं कूरियर से कॉल नहीं करवा सकता। आप कब उपलब्ध होंगे?",
          "கூரியர் அழைப்பை ஏற்பாடு செய்ய முடியாது. நீங்கள் எப்போது இருப்பீர்கள்?",
        ),
      );
    if (topic === "opening")
      return info(
        L(
          "I can’t verify whether this seller allows opening before payment. Please check the order terms with the seller before accepting.",
          "Payment se pehle parcel kholne ke liye seller ki policy check karein.",
          "भुगतान से पहले खोलने की अनुमति विक्रेता की शर्तों में देखें।",
          "பணம் செலுத்தும் முன் திறக்கலாமா என்பதை விற்பனையாளரின் விதிகளில் பார்க்கவும்.",
        ),
      );
    if (topic === "damaged")
      return info(
        L(
          "I’m sorry about the damage. Has the parcel already been delivered, or are you deciding whether to accept it?",
          "Nuksaan ke liye sorry. Parcel le liya hai ya abhi lena baaki hai?",
          "नुकसान के लिए खेद है। पार्सल मिला है या अभी लेना बाकी है?",
          "சேதத்திற்கு மன்னிக்கவும். பார்சலை ஏற்கனவே பெற்றுவிட்டீர்களா?",
        ),
      );
    if (topic === "exact_time" && !s.booked) return info(say(s.lang, "slot"));
  }
  const recap =
    /\b(?:what (?:did i (?:ask|say|pick|select|tell|choose|book)|was (?:my|the) (?:slot|date|time|request))|remind me|recap|do you remember|which (?:date|day|time|slot) did i|maine kya|yaad hai)\b|मैंने क्या|याद है|நான் என்ன|நினைவில்/.test(
      t,
    );
  if (
    recap ||
    (p?.topic === "recap" &&
      !s.intent &&
      !u.reject(t) &&
      !u.payment(t) &&
      !u.timing(t, now).date)
  ) {
    if (s.booked) return info(assist(s, "where is my order", now)!);
    if (s.proposal) return s.last;
    const pref = s.preference;
    if (pref && (pref.date || pref.slot) && now - pref.at < 30 * 60000) {
      s.recapAt = now;
      const detail =
        pref.date && pref.slot
          ? when(s.lang, { date: pref.date, slot: pref.slot })
          : pref.date || say(s.lang, pref.slot!);
      return info(
        L("You mentioned ", "Aapne kaha tha ", "आपने चुना था ", "நீங்கள் சொன்னது ") +
          detail +
          ". " +
          L(
            "It isn’t booked yet. Would you like to use that time?",
            "Abhi book nahi hua. Wahi time rakhein?",
            "अभी बुक नहीं हुआ। वही समय रखें?",
            "இன்னும் பதிவாகவில்லை. அதே நேரம் வேண்டுமா?",
          ),
      );
    }
    if (s.result === "address") return info(say(s.lang, "address"));
    if (s.payment === "PREPAID_PENDING")
      return info(limit(s, "pending_payment"));
    return info(
      L(
        "We haven’t picked a delivery slot yet. Which day suits you?",
        "Slot abhi nahi chuna. Kaunsa din theek hai?",
        "अभी समय नहीं चुना। कौन सा दिन ठीक है?",
        "நேரம் இன்னும் தேர்வு செய்யவில்லை. எந்த நாள் வசதி?",
      ),
    );
  }
  if (s.booked || s.intent === "address") return;
  const availability =
    /\b(?:available (?:days|dates|slots|times)|what (?:days|dates|slots|times)|when can you (?:deliver|come)|which days|choices of dates|when are you free)\b|कौन से दिन|எந்த நாட்கள்/.test(
      t,
    );
  if (
    availability ||
    (p?.topic === "available_days" &&
      !u.reject(t) &&
      !u.payment(t) &&
      !u.timing(t, now).date)
  ) {
    const days = u
      .dates(now)
      .filter((date) => !u.elapsed(date, "evening", now))
      .map((d) =>
        new Intl.DateTimeFormat(
          { en: "en-IN", hi: "hi-IN", ta: "ta-IN", hinglish: "en-IN" }[s.lang],
          { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" },
        ).format(new Date(d)),
      );
    return info(
      L(
        "I can offer ",
        "Available din hain ",
        "उपलब्ध दिन हैं ",
        "கிடைக்கும் நாட்கள் ",
      ) +
        days.join(" · ") +
        ". " +
        say(s.lang, "slot"),
    );
  }
  if (
    /^(?:same (?:time|day|slot)|that time|as before|wahi (?:time|din)|वही समय|அதே நேரம்)[.! ]*$/.test(
      t,
    ) &&
    s.intent === "reattempt" &&
    !(s.draft.slot && s.draft.date)
  )
    return say(s.lang, s.draft.date ? "slot" : "dates");
  if (!p || skip(s, t)) return;
  if (p.topic === "security") return info(limit(s, "customer_or_security"));
  // A correction can refer to a retained day across a question about cost.
  // Never let a "multiple" label obscure a single explicit replacement.
  const change = u.timing(t, now);
  if (
    s.intent === "reattempt" &&
    (change.date || change.slot) &&
    !change.ambiguous &&
    !change.exact &&
    !u.reject(t) &&
    !u.payment(t) &&
    !/[?]|\b(?:or|if|unless|and|also)\b/i.test(t)
  )
    return;
  if (
    p.topic === "multiple" ||
    (p.topic === "clarify" &&
      p.question &&
      !u.reject(t) &&
      !u.payment(t) &&
      !u.timing(t, now).slot &&
      !u.timing(t, now).date &&
      !u.cause(t) &&
      !s.proposal)
  ) {
    return info(p.question || limit(s, "mixed_request"));
  }
  if (
    u.reject(t) ||
    u.denyOrder(t) ||
    u.payment(t) ||
    u.cause(t) ||
    u.timing(t, now).date ||
    u.timing(t, now).slot
  )
    return;
  const map: Partial<Record<Plan["topic"], string>> = {
    tracking: "where is my order",
    cost: "how much do i owe",
    payment_options: "payment options",
    courier: "courier phone number",
  };
  const mapped = map[p.topic];
  if (mapped) return assist(s, mapped, now);
  if (p.topic === "complaint")
    return info(
      L(
        "I’m sorry this delivery has been difficult. What went wrong with the last attempt?",
        "Sorry, pichli delivery mein kya dikkat hui?",
        "माफ़ कीजिए। पिछली डिलीवरी में क्या परेशानी हुई?",
        "மன்னிக்கவும். முந்தைய டெலிவரியில் என்ன பிரச்சினை?",
      ),
    );
  if (p.topic === "unrelated") return info(say(s.lang, "redirect"));
}
export function empathize(
  s: Case,
  p: Plan | undefined,
  text: string,
  previous: string,
) {
  if (
    !p ||
    !text ||
    p.topic === "complaint" ||
    p.topic === "security" ||
    s.phase === "confirm" ||
    s.phase === "done" ||
    s.phase === "closed" ||
    s.phase === "suppressed" ||
    s.phase === "writing" ||
    s.intent === "address" ||
    /sorry|माफ़|மன்னிக்க|pareshani/i.test(text)
  )
    return text;
  const prefix =
    p.tone === "frustrated"
      ? tr(
          s.lang,
          "I’m sorry this has been frustrating.",
          "Pareshani ke liye sorry.",
          "परेशानी के लिए माफ़ कीजिए।",
          "உங்களுக்குச் சிரமம் ஏற்பட்டதற்கு மன்னிக்கவும்.",
        )
      : p.tone === "inconvenienced"
        ? tr(
            s.lang,
            "I’m sorry for the inconvenience.",
            "Sorry, aapko dikkat hui.",
            "असुविधा के लिए खेद है।",
            "சிரமத்திற்கு மன்னிக்கவும்.",
          )
        : p.tone === "confused"
          ? tr(
              s.lang,
              "Let’s clear that up.",
              "Chaliye, samajhte hain.",
              "चलिए, इसे समझते हैं।",
              "இதைத் தெளிவுபடுத்தலாம்.",
            )
          : "";
  if (!prefix || previous?.startsWith(prefix)) return text;
  return prefix + " " + text;
}
