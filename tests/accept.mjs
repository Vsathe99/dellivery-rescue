import { request } from "../local.mjs";
import assert from "node:assert/strict";
import { dates, istDate } from "../src/understand.ts";
const hosted = process.argv[2],
  call = hosted ? fetch : request,
  base = hosted || "https://test.invalid";
let cookie, state;
async function post(path, b = {}, status = 200) {
  const r = await call(
    new Request(base + path, {
      method: "POST",
      headers: {
        cookie,
        "X-Desk": "1",
        "X-Chat": "1",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(b),
    }),
  );
  const data = await r.json();
  assert.equal(r.status, status, path + " " + JSON.stringify(data.error));
  return data;
}
async function open() {
  const r = await call(new Request(base + "/"));
  cookie = r.headers
    .getSetCookie()
    .find((v) => v.startsWith("rescue="))
    .split(";")[0];
  state = await post("/chat/open");
  assert.equal(state.lines.length, 0);
  assert(!state.shipment);
  assert.equal((await post("/ops/list")).rows.length, 0);
}
const fresh = async () =>
  (state = await post("/chat/new", { version: state.version }));
async function send(text, re) {
  const old = state;
  state = await post("/chat/send", { text, version: state.version });
  assert.equal(state.lines[old.lines.length]?.side, "customer");
  const reply = state.lines.at(-1);
  console.log(text, reply.text.slice(0, 140));
  assert.equal(reply.side, "agent");
  if (re) assert.match(reply.text, re);
  assert(!/flagged|transferred|telegram/i.test(reply.text));
}
await open();
const date = dates(Date.now()).find((d) => d > istDate(Date.now()));
await send("Hi", /How can I help/);
await send("Where is my order?", /couldn’t reach/);
await send("Can I speak to a human?", /AI assistant/);
const stale = state.version;
await send(date + " evening", /Schedule/);
await post("/chat/send", { text: "yes", version: stale }, 409);
await send("yes", /scheduled/);
await send("when will it arrive?", /scheduled/);
let list = await post("/ops/list");
const id = list.rows[0].id;
assert.equal(list.rows[0].outcome, "reattempt");
await post("/ops/action", { id, action: "claim" }, 404);
await post("/chat/telegram", {}, 404);
assert.equal(
  (await post("/ops/detail", { id })).events.filter(
    (e) => e.event === "verified",
  ).length,
  1,
);
if (!hosted) {
  await fresh();
  await send("मेरा पार्सल कहाँ है?", /पते|पता/);
  await send("कल शाम", /डिलीवरी|उपलब्ध/);
  await fresh();
  await send("என் ஆர்டர் எங்கே?", /டெலிவரி|நேரம்|பணம்/);
  await fresh();
  await send("mera parcel kaha hai", /Dobara/);
  await send("how much do i owe", /1,299/);
  await send("cancel my order", /confirm/);
  await send("how much do i owe", /1,299/);
  await send("yes");
  assert(!state.result);
  await send("i want to cancel", /confirm/);
  await send("too expensive", /confirm/);
  await send("yes", /Return to sender confirmed/);
  assert(
    (await post("/ops/list")).rows.some(
      (r) => r.reason === "price" && r.outcome === "rto",
    ),
  );
  await fresh();
  await send("My address is wrong");
  await send("Flat 8, Demo Road, near Blue Mall, 411021", /Update/);
  await send("yes", /updated/);
  await fresh();
  await send("Can I pay online?", /Switch/);
  await send("yes", /simulation/);
  await fresh();
  await send("My phone is 1234567890");
  assert(!JSON.stringify(state).includes("1234567890"));
  await send("STOP", /stopped/);
  assert.equal(state.phase, "suppressed");
  const again = await post("/chat/send", {
    text: "help",
    version: state.version,
  });
  assert.deepEqual(again.lines, state.lines);
}
await open();
await post("/ops/detail", { id }, 404);
console.log("PASS AI-only support and visitor isolation");
