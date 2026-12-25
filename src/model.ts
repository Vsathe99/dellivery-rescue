// A local character n-gram nearest-neighbour intent model. Prototypes are
// authored here, independent of the evaluation pack. Its output is advisory.
// No user input or embedding leaves this process. Never predict consent.
const prototypes = {
  schedule: [
    "can you redeliver",
    "send the parcel again",
    "come back later",
    "please try delivering again",
    "reschedule my parcel",
    "i still need the parcel",
    "choose another time",
    "bring it some other day",
    "drop it off later",
    "please rearrange the delivery",
    "fir se bhejo",
    "dobara bhej dena",
    "dubara delivery chahiye",
    "फिर से भेजें",
    "दोबारा कोशिश करें",
    "மீண்டும் அனுப்பவும்",
    "திரும்ப கொண்டு வாருங்கள்",
  ],
  address: [
    "fix my location",
    "change where you deliver",
    "update shipping details",
    "the house number is incorrect",
    "you went to a different building",
    "delivery location shifted",
    "ghar badal gaya",
    "ghar ka pata badalna hai",
    "मेरा पता बदल गया",
    "घर बदल दिया",
    "வீடு மாறிவிட்டேன்",
    "முகவரியை மாற்றவும்",
  ],
  cash: [
    "i do not have enough money",
    "no change for cash",
    "short of cash",
    "can i use my card",
    "pay electronically",
    "switch to digital payment",
    "cash nahi tha",
    "पैसे नहीं हैं",
    "नकद नहीं है",
    "கையில் பணம் இல்லை",
  ],
  decline: [
    "i have changed my mind",
    "please take it away",
    "no longer needed",
    "not interested anymore",
    "i would like to decline",
    "changed my mind",
    "order nahi lena",
    "mujhe ab nahi lena",
    "मुझे अब नहीं लेना",
    "எனக்கு தேவையில்லை",
  ],
  human: [
    "can i speak to someone",
    "i need a supervisor",
    "put me through to a person",
    "get a representative",
    "kisi se baat karni hai",
    "किसी से बात करनी है",
    "ஒருவரிடம் பேச வேண்டும்",
  ],
};
type Intent = keyof typeof prototypes;
function features(text: string) {
  const v = new Map<string, number>();
  for (const word of text
    .toLowerCase()
    .replace(/[^\p{L}\p{M} ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)) {
    const w = "^" + word + "$";
    for (let n = 3; n <= 4; n++)
      for (let i = 0; i + n <= w.length; i++) v.set(w.slice(i, i + n), 1);
  }
  return v;
}
const examples = (Object.keys(prototypes) as Intent[]).flatMap((intent) =>
  prototypes[intent].map((p) => ({ intent, v: features(p) })),
);
const idf = new Map<string, number>();
for (const { v } of examples)
  for (const g of v.keys()) idf.set(g, (idf.get(g) ?? 0) + 1);
function weight(v: Map<string, number>) {
  let norm = 0;
  for (const g of v.keys()) {
    const w = 1 + Math.log((examples.length + 1) / (1 + (idf.get(g) ?? 0)));
    norm += w * w;
    v.set(g, w);
  }
  for (const [g, x] of v) v.set(g, x / Math.sqrt(norm));
  return v;
}
for (const e of examples) weight(e.v);
export function predict(text: string) {
  const v = weight(features(text)),
    scores = new Map<Intent, number>();
  for (const e of examples) {
    let sim = 0;
    for (const [k, x] of e.v) sim += x * (v.get(k) ?? 0);
    scores.set(e.intent, Math.max(scores.get(e.intent) ?? 0, sim));
  }
  const [first, second] = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  return first[1] >= 0.48 && first[1] - second[1] >= 0.12
    ? first[0]
    : undefined;
}
