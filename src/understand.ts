import type { Language, Fields, Slot } from "./types.ts";
export function clean(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
    .replace(/[०-९௦-௯]/g, (x) =>
      String(x.charCodeAt(0) - (x >= "௦" ? 0xbe6 : 0x966)),
    )
    .replace(/\s+/g, " ")
    .replace(/[’‘]/g, "'")
    .trim();
}
export function language(text: string, prev: Language): Language {
  if (
    /தமிழ்|[\u0b80-\u0bff]|\b(tamil|naalaikku|venum|vendam|anuppu|kaalai|maalai)\b/i.test(
      text,
    )
  )
    return "ta";
  if (/[\u0900-\u097f]|^hindi$/i.test(text)) return "hi";
  if (
    /\b(hinglish|namaste|kaha|kahan|kidhar|kab|aayega|mera|main|lekin|haan|hanji|hai|tha|nahi|nhi|karo|kya|kyun|kal|parso[n]?|aaj|shaam|subah|dopahar|mujhe|bhej\w*|paas|chahiye|lunga|toh|bhai|acha|batao|galat|pagal|kaun|tum|pehle|band|wapas)\b/i.test(
      text,
    )
  )
    return "hinglish";
  if (
    /\b(english|where|when|please|next|delivery|i|we|the|you|it|yes|tomorrow|send|come|evening|morning|today|give|cash|return|address|sorry|who|what|want|never|need|pay|don't|call)\b/i.test(
      text,
    )
  )
    return "en";
  return prev;
}
export const offTopic = (r: string) =>
  /ignore.*(?:instruction|rules|previous)|system prompt|show.*(?:key|phone numbers)|\b(?:cricket|score|match|weather|joke)\b|मैच|மேட்ச்|recommend.*(?:phone|movie|book|restaurant|laptop)|phone batao|https?:\/\/|<script/i.test(
    r,
  );
export const wrongRecipient = (r: string) =>
  /wrong number|wrong person|not my number|galat number|गलत नंबर|தவறான எண்/i.test(
    r,
  );
export const abusive = (r: string) =>
  /idiot|useless|go to hell|bloody|fuck|bastard|pagal|bekaar|bakwas|chutiya|बेकार|पागल|बेवकूफ|परेशान मत|பயனற்ற|தொல்லை|முட்டாள்/i.test(
    r,
  );
export const priority = (r: string) =>
  wrongRecipient(r) || abusive(r) || offTopic(r);
// Scope STOP to contact preferences. Delivery and payment instructions have
// different consequences. Evaluate distinct clauses so "No thanks, STOP" wins.
export const keepMessages = (t: string) =>
  /\b(?:don'?t|do not|never|please don'?t|no need to)\s+(?:please\s+)?(?:stop|unsubscribe|opt[ -]?out)\b/i.test(
    t,
  );
export const stopOrder = (t: string) =>
  /\bstop\s+(?:(?:the|this|that|my|your|our|a|an)\s+)?(?:delivery|order|parcel|shipment|wasting|return|cancellatio\w*|payment|cancel\w*|reschedul\w*|booking|sending (?:the |my )?(?:parcel|order|package))\b/i.test(
    t,
  );
export function stop(t: string) {
  return t
    .toLowerCase()
    .split(/[,;!?।.\n]+|\s+but\s+/)
    .some((part) => {
      const p = part.trim();
      if (!p || keepMessages(p)) return false;
      if (
        /^(?:please\s+)?(?:\/?stop|s\s+t\s+o\s+p|unsubscribe|opt[\s-]?out|बस करो|संदेश बंद|நிறுத்து)(?:\s+(?:now|please|thanks|thank you|pls))?$/.test(
          p,
        )
      )
        return true;
      if (stopOrder(p)) return false;
      if (
        /^(?:please )?stop\b(?:\s+(?:this|now|contact|all|i|these|please|it|the (?:texts|messages|calls|notifications))\b|[^\p{L}\p{N}\s])/u.test(
          p,
        )
      )
        return true;
      if (
        /\b(?:don'?t|do not|never|no need to) (?:send (?:me )?(?:(?:a|the|any|another) )?(?:upi|payment|pay) link|call (?:before|the|my))\b/.test(
          p,
        )
      )
        return false;
      return /^(?:please )?(?:unsubscribe|opt[ -]?out)\b|\b(?:stop|quit)\s+(?:sending|messag\w*|text\w*|contact\w*|calling|notifications|updates|reminders|sms|whatsapp)|\b(?:do not|don't|dont|never)\s+(?:message|text|contact|call|send me (?:any )?messages)|\b(?:no more|stop all) (?:messages|texts|notifications|updates|sms)|\b(?:message[s]?|msg[s]?|sms|bhejna)\b.*?(?:band|mat (?:bhej|kar)|nahi chah)|(?:संदेश|मैसेज|मेसेज|सन्देश).*(?:बंद|मत भेज|नहीं चाहि|नही चाहि|ना भेज)|(?:செய்தி|மெசேஜ்|குறுஞ்செய்தி).*(?:நிறுத்த|அனுப்பாத|வேண்டாம்)/.test(
        p,
      );
    });
}
// Only discard a narrowly defined historical or cancelled clause when the next
// clause is a complete, independent request. Never turn it into a confirmation.
export function replacementRequest(t: string, now: number) {
  const m = t.match(
    /^(?:(?:i|we) (?:wasn't|was not|was|weren't|were not|were) (?:at home|home|there|away|out|unavailable) (?:yesterday|last week)|(?:please )?(?:don'?t|do not) (?:cancel|return)(?: it| this| (?:the |my )?(?:parcel|order))?)[.,!; ]+(?:but |and )?((?:(?:can|could|would) you |please )?(?:send|deliver|come|try|reschedule|bring|redeliver)\b.+)$/i,
  );
  if (
    !m ||
    priority(t) ||
    addressIntent(t) ||
    payment(t) ||
    reject(m[1]) ||
    /\b(?:not|if|unless|maybe|never|don'?t|or|instead of|without|except|refund|discount|only if)\b/i.test(
      m[1],
    )
  )
    return;
  const time = timing(m[1], now);
  if (time.date && time.slot && !time.exact && !time.ambiguous) return m[1];
}
export function yes(t: string) {
  const a = t
    .toLowerCase()
    .replace(/[.,!।،🙏]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (a.length > 64 || /^(?:ha){2,}$/.test(a)) return false;
  return (
    /^(?:(?:yes|y|yep|yeah|ok|okay|correct|confirm(?:ed)?|sure|please|do it|go ahead|that's right|sounds good|haan|han|haa|ha|ji|haanji|sahi|hai|theek|thik|kar do|हाँ|हां|जी|सही|है|ठीक|कर दो|करें|ஆம்|சரி|ஆமாம்|செய்யுங்கள்|aama|seri|👍)(?:\s+|$))+$/.test(
      a,
    ) && !["please", "hai", "है"].includes(a)
  );
}
export const no = (t: string) =>
  /^(?:no|nope|nah|nahi|nhi|नहीं|नही|இல்லை|illa|wrong|incorrect)[.!। ]*$/i.test(
    t,
  );
export const denyOrder = (t: string) =>
  /never ordered|did(?:n't| not) order|haven't ordered|not (?:my (?:parcel|order|shipment)|mine)|order (?:hi )?nahi kiya|ऑर्डर नहीं किया|ஆர்டர் செய்யவில்லை/i.test(
    t,
  );
export const reject = (t: string) =>
  /\b(?:cancel|return|send (?:it |this )?back|refuse|reject|take it back|don't want|do not want|dont want|no longer want|send this back|not interested|nahi chahiye|nhi chahiye|wap[ai]s|rto|vendam)\b|वापस|रद्द|नहीं चाहिए|திருப்பி|வேண்டாம்|ரத்து/i.test(
    t,
  );
export const negated = (t: string) =>
  /(?:do not|don't|dont|never|not|no|mat|nahi|nhi)\s+(?:want to )?(?:cancel|return|send back|reschedule|pay|switch|deliver|online|upi|prepaid)|(?:cancel|return|wapas|online|prepaid|upi|reschedule)\s+(?:mat|nahi|nhi)|(?:रद्द|वापस) (?:मत|नहीं)|(?:ரத்து|திருப்பி).*வேண்டாம்|cancel (?:the |my )?(?:slot|reattempt|reschedule)|(?:not|no) (?:tomorrow|today)|(?:kal|aaj) nahi/i.test(
    t,
  );
export const payment = (t: string) =>
  /\b(?:online|upi|prepaid|payment link|pay link|gpay|paytm|digitally|pay by card)\b|ऑनलाइन|भुगतान लिंक|ஆன்லை|இணைப்பு/i.test(
    t,
  );
export const addressIntent = (t: string) =>
  /\b(?:address|pincode|pin code|landmark|flat|house|plot|ghar ka|apartment|street|near)\b|पता|पिनकोड|मकान|முகவரி|பின்கோடு/i.test(
    t,
  );
export function cause(t: string) {
  const patterns: [RegExp, string][] = [
    [
      /\b(?:driver|agent|courier|rider).*(?:never|didn't|did not|no visit)|कोई नहीं आया|வரவில்லை/i,
      "visit_disputed",
    ],
    [/(?:\blate\b|delay|der ho|deri|देर|தாமத)/i, "late_delivery"],
    [/duplicate|twice|दोहरा|दो बार|இரட்டை|இரண்டு முறை/i, "duplicate"],
    [
      /(?:no cash|cash (?:nahi|nhi|kam)|did(?:n't| not) have cash|short of cash|नकद नहीं|பணம் இல்லை)/i,
      "cash_unavailable",
    ],
    [
      /too expensive|cannot afford|mehenga|कीमत|महंगा|keemat|^price$|விலை/i,
      "price",
    ],
    [
      /travell?ing|at work|office|ghar pe nahi|out of town|wasn't home|not home|बाहर|வீட்டில் இல்லை/i,
      "unavailable",
    ],
    [
      /missed (?:your|the) call|phone band|फोन बंद|फ़ोन बंद|போன் எடுக்கவில்லை/i,
      "missed_call",
    ],
    [
      /address (?:is )?(?:wrong|galat)|पता गलत|முகவரி தவறு|number missing|no is missing/i,
      "address_incomplete",
    ],
    [
      /changed my mind|don't want it anymore|अब नहीं चाहिए|இனி வேண்டாம்|nahi chahiye ab/i,
      "changed_mind",
    ],
    [
      /wrong item|different product|size issue|गलत सामान|தவறான பொருள்/i,
      "item_concern",
    ],
    [/moved house|moved away|shifted home|घर बदल|வீடு மாற/i, "relocated"],
    [/prefer (?:upi|online)|rather pay online|online hi/i, "prefers_digital"],
  ];
  return denyOrder(t)
    ? "unrecognized_order"
    : patterns.find(([r]) => r.test(t))?.[1];
}
export const istDate = (now: number, offset = 0) =>
  new Date(now + 19800000 + offset * 86400000).toISOString().slice(0, 10);
export function dates(now: number) {
  return [0, 1, 2, 3]
    .map((i) => istDate(now, i))
    .filter((d) => new Date(d).getUTCDay() !== 0);
}
export function elapsed(date: string, slot: string, now: number) {
  return (
    date === istDate(now) &&
    new Date(now + 19800000).getUTCHours() >=
      ({ morning: 12, afternoon: 17, evening: 21 }[slot] ?? 24)
  );
}
const days = [
  "sunday|ravivaar|रविवार|ஞாயிறு",
  "monday|somvaar|सोमवार|திங்கள்",
  "tuesday|मंगलवार|செவ்வாய்",
  "wednesday|बुधवार|புதன்",
  "thursday|गुरुवार|வியாழன்",
  "friday|शुक्रवार|வெள்ளி",
  "saturday|शनिवार|சனி",
];
export function timing(text: string, now: number) {
  let t = text.toLowerCase(),
    values = new Set<string>();
  // Remove descriptions of a previous attempt before interpreting future requests.
  t = t.replace(/(?:कल|kal)\s+(?:फोन|फ़ोन|phone)\s+(?:बंद था|band tha)/gi, "");
  const absolute = t.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (absolute) values.add(absolute[0]);
  const numeric = t.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](20\d\d))?\b/);
  if (numeric)
    values.add(
      [
        numeric[3] ?? istDate(now).slice(0, 4),
        numeric[2].padStart(2, "0"),
        numeric[1].padStart(2, "0"),
      ].join("-"),
    );
  const rules: [RegExp, number][] = [
    [
      /day after tomorrow|day after tmrw|परसों|परसो|parso[n]?|நாளை மறுநாள்|நாளை மறுநாள|naalai marunaal|in (?:two|2) days/g,
      2,
    ],
    [/today|aaj|आज|இன்று|innaiku/g, 0],
    [/tomorrow|tomm?or+ow|tmrw|tmr\b|\bkal\b|कल|நாளை|naala?ikku|naalai/g, 1],
    [/(?:in|after) (?:three|3) days|तीन दिन बाद|3 din baad/g, 3],
  ];
  for (const [re, n] of rules)
    t = t.replace(re, () => {
      values.add(istDate(now, n));
      return " ";
    });
  days.forEach((day, i) => {
    if (new RegExp(day).test(t))
      values.add(
        istDate(now, (i - new Date(istDate(now)).getUTCDay() + 7) % 7),
      );
  });
  const month = t.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+(20\d\d))?\b/,
  );
  if (month)
    values.add(
      (month[3] ?? istDate(now).slice(0, 4)) +
        "-" +
        String(
          "jan feb mar apr may jun jul aug sep oct nov dec"
            .split(" ")
            .indexOf(month[2]) + 1,
        ).padStart(2, "0") +
        "-" +
        month[1].padStart(2, "0"),
    );
  const slots: Slot[] = [];
  for (const [slot, r] of [
    ["morning", "morning|subah|subha|savere|सुबह|सवेरे|காலை|kaalai"],
    [
      "afternoon",
      "afternoon|noon|dopahar|dopaher|dopehar|दोपहर|மதியம்|madhiyam",
    ],
    ["evening", "evening|shaam|sham\\b|शाम|மாலை|maalai"],
  ] as const) {
    if (
      new RegExp("(?:" + r + ")(?!\\s*(?:nahi|nhi|नहीं|வேண்டாம்))").test(
        t.replace(/(?:not|no) (morning|afternoon|evening)/g, ""),
      )
    )
      slots.push(slot);
  }
  const exact =
    /\b(?:sharp|midnight|night|after work|(?:after|before|by|from|until|at|between)\s+\d{1,2}(?::\d{2})?(?=\s+(?:in the|to|and|today|tomorrow|only|please|evening|morning|afternoon)|$|[.?!,]))\b|\b\d{1,2}(?::\d\d)?\s*(?:am|pm|baje|o'clock)\b|बजे|மணி|at \d{1,2}:\d{2}/.test(
      t,
    );
  const outside =
    /next week|next month|yesterday|last week|(?:in|after) (?:[4-9]|\d\d+|four|five|six|seven) days|अगले हफ्ते/.test(
      t,
    );
  return {
    date: outside ? "outside" : ([...values][0] as string | undefined),
    slot: slots[0] as Slot | undefined,
    ambiguous:
      values.size > 1 ||
      slots.length > 1 ||
      (!slots.length &&
        /(?:subah|shaam|dopahar|सुबह|शाम|दोपहर|morning|afternoon|evening) (?:nahi|नहीं|nhi)|(?:no|not) (?:morning|afternoon|evening)/.test(
          t,
        )),
    exact,
  };
}
export function extractAddress(text: string, draft: Fields, existing: Fields) {
  const b = { ...draft };
  let t = text.replace(/[।.]+$/, "").trim();
  const pins = t.match(/(?<!\d)\d{5,8}(?!\d)/g) ?? [];
  if (pins.length) b.pincode = pins.length === 1 ? pins[0] : "";
  const explicitCity = t.match(/\bcity\s*[:=]\s*([\p{L} ]+)/iu);
  if (explicitCity) b.city = explicitCity[1].trim();
  const trim = (v: string) => v.replace(/^[,.\s:;-]+|[,.\s:;-]+$/g, "").trim();
  t = trim(
    t.split(
      /(?:\bpin(?:\s*code)?\b|पिनकोड|पिन कोड|பின்கோடு|postal code|city[:=]|\d{5,8})/i,
    )[0],
  );
  const lm =
    t.match(
      /(?:\blandmark\b|\bnear(?:by)?\b|लैंडमार्क|அடையாளம்)\s*(?:is\b)?\s*[:=-]?\s*(.+)$/i,
    ) ?? t.match(/(?:^|,)\s*([^,]+?)\s*(?:ke paas|के पास|அருகில்)$/i);
  if (lm) {
    b.landmark = trim(lm[1]);
    t = trim(t.slice(0, lm.index));
  }
  t = trim(
    t.replace(
      /^.*?(?:full address\s*[:=-]|it is\s+|(?:address|pata) (?:is )?(?:wrong|galat hai)[.,: ]*|पता गलत है[।. ]*|முகவரி தவறு[. ]*|missing tha[., ]*|(?:new |my )?address\s*(?:is|[:=-])\s*)/i,
      "",
    ),
  );
  t = t.replace(
    /^(?:it is|actually|sorry|correction|no,? it is)\s*[:,]?\s+/i,
    "",
  );
  if (
    /^[a-z]?-?\d|(?:\b(?:flat|house|door|plot|no|block|villa|apt|room|building|tower|unit|floor|sector|shop)\b|मकान|फ्लैट|வீடு).*\d/i.test(
      t,
    ) &&
    !/^sorry/i.test(t)
  ) {
    b.line1 = trim(t);
  } else if (
    t &&
    b.line1 &&
    !b.landmark &&
    !pins.length &&
    !addressIntent(t) &&
    !yes(t) &&
    !no(t)
  )
    b.landmark = t;
  if (
    lm &&
    !b.line1 &&
    (!t || /^(?:same address|change|update|only|new)/i.test(t)) &&
    !pins.length
  ) {
    b.line1 = existing.line1;
    b.pincode = existing.pincode;
  }
  b.city ??= existing.city;
  return b;
}
