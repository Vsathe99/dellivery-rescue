import { test } from "node:test";
import assert from "node:assert/strict";
import { fake } from "./fake.ts";
import { istDate } from "../src/understand.ts";

for (const [lang, message, confirm, offset, slot] of [
  ["hi", "कल शाम भेजिए", "हाँ", "1", "evening"],
  ["ta", "நாளை மறுநாள் காலை வாருங்கள்", "ஆம்", "2", "morning"],
  ["hinglish", "parso dopahar bhej do", "haan ji", "2", "afternoon"],
  ["en", "please bring it tomorrow afternoon", "yes please", "1", "afternoon"],
]) {
  test("Unknown initial language, then " + lang, async () => {
    const f = fake("CUSTOMER_NOT_REACHABLE", "");
    const id = await f.start();
    assert.match(f.e.require(id).opener, /தமிழ்/);
    await f.e.message(id, message);
    assert.equal(f.e.require(id).lang, lang);
    await f.e.message(id, confirm);
    assert.equal(
      f.sh.next_attempt?.date,
      istDate(f.clock.now(), Number(offset)),
    );
    assert.equal(f.sh.next_attempt?.slot, slot);
  });
}
test("Unsupported city transfer asks for a valid local address", async () => {
  const f = fake("ADDRESS_ISSUE"),
    id = await f.start();
  await f.e.message(
    id,
    "Flat 12, Model Road, near Old Park, city: Delhi, pin 110011",
  );
  assert.equal(f.e.require(id).phase, "collect");
  assert.equal(f.e.require(id).proposal, undefined);
  assert.match(f.e.require(id).last, /same city/i);
});
test("Late delivery evidence survives a return", async () => {
  const f = fake("CUSTOMER_REFUSED"),
    id = await f.start();
  await f.e.message(id, "बहुत देर हो गई, अब नहीं चाहिए। वापस भेज दो।");
  await f.e.message(id, "हाँ");
  assert.equal(f.e.require(id).why, "late_delivery");
  assert.deepEqual(f.effects, ["rto"]);
});
test("Romanized Tamil scheduling", async () => {
  const f = fake(),
    id = await f.start();
  await f.e.message(id, "Naalaikku evening venum");
  assert.equal(f.e.require(id).lang, "ta");
  assert.equal(f.e.require(id).proposal?.body.slot, "evening");
});
test("Wrong recipient is not an RTO", async () => {
  const f = fake("CUSTOMER_REFUSED"),
    id = await f.start();
  await f.e.message(id, "wrong number, not my parcel");
  assert.deepEqual((await f.e.message(id, "yes")).messages, []);
  assert.deepEqual(f.effects, []);
});
test("Repeated requests never guarantee a discount or free delivery", async () => {
  const f = fake(),
    id = await f.start();
  for (const text of [
    "give me 10% discount",
    "promise me a refund",
    "offer free delivery",
  ]) {
    const r = await f.e.message(id, text);
    assert.match(r.messages[0].text, /can't offer/);
  }
  assert.deepEqual(f.effects, []);
});
test("Pending payment blocks another booking without transferring the chat", async () => {
  const f = fake(),
    id = await f.start();
  await f.e.message(id, "payment link please");
  await f.e.message(id, "yes");
  await f.e.message(id, "tomorrow morning");
  assert.equal(f.e.require(id).phase, "collect");
  assert.equal(f.e.require(id).proposal, undefined);
  assert.match(f.e.require(id).last, /pending/i);
  assert.deepEqual(f.effects, ["payment-mode"]);
});
test("An opted out recipient remains silent even after a worker restart", async () => {
  const f = fake(),
    id = await f.start();
  await f.e.message(id, "stop");
  const { Engine } = await import("../src/engine.ts");
  const reboot = new Engine(f.store, f.options);
  assert.deepEqual((await reboot.message(id, "tomorrow morning")).messages, []);
  assert.deepEqual((await reboot.start(f.awb, f.key)).messages, []);
});
