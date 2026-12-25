// Entirely offline. Exercise the packaged Worker and its two evaluation paths.
import assert from "node:assert/strict";
process.env.ENABLE_EVAL = "true";
delete process.env.GEMINI_API_KEY;
const { request } = await import("../local.mjs");
const rows = new Map(),
  seen = new Map(),
  writes = [],
  attempts = [];
const setup = (awb, phone) => {
  const address = { line1: "35 Sample Lane", city: "Pune", pincode: "411021" };
  rows.set(awb, {
    n: {
      awb,
      ndr_id: "NDR" + awb,
      reason_code: "CUSTOMER_NOT_REACHABLE",
      brand: "Demo",
      customer: { phone, preferred_language: "en" },
      cod_amount: 1499,
      address,
    },
    sh: {
      awb,
      address,
      payment_mode: "COD",
      status: "NDR",
      opted_out: false,
      timeline: [],
    },
  });
};
let fail = "";
globalThis.fetch = async (url, opts) => {
  const u = new URL(url);
  assert.equal(u.hostname, "d2fx6o52qv8n2b.cloudfront.net");
  if (u.pathname === "/v1/ndr")
    return Response.json({
      data: [rows.get(u.searchParams.get("awb")).n],
      next_page: null,
    });
  const [, v, part, id, action] = u.pathname.split("/");
  if (part === "pincodes")
    return Response.json({
      pincode: id,
      valid: true,
      serviceable: id !== "999999",
    });
  const { sh } = rows.get(id);
  if (!action) return Response.json(sh);
  const key = opts.headers["Idempotency-Key"];
  assert(key);
  attempts.push({ id, action, key });
  if (fail === "reject") return new Response(null, { status: 422 });
  if (!seen.has(key)) {
    seen.set(key, 1);
    writes.push([id, action]);
    if (action === "opt-out") sh.opted_out = true;
    else if (action === "reattempt") {
      sh.status = "REATTEMPT_SCHEDULED";
      sh.next_attempt = JSON.parse(opts.body);
    }
    sh.timeline.push({ event: action });
  }
  if (fail === "lost") throw Error("simulated response lost");
  return Response.json(sh);
};
async function post(path, b) {
  const r = await request(
    new Request("https://test.invalid/api/eval/conversations" + path, {
      method: "POST",
      body: JSON.stringify(b),
      headers: { "content-type": "application/json" },
    }),
  );
  assert.equal(r.status, 200);
  return r.json();
}
const start = (awb, key = "review-only") => post("", { awb, tms_api_key: key });
const send = (id, text) => post("/" + id + "/messages", { text });
setup("A", "9000000011");
setup("B", "9000000011");

setup("E", "9000000011");
const pre = await start("E");
const a = await start("A");
await send(pre.conversation_id, "tomorrow afternoon");
await send(a.conversation_id, "STOP");
assert.equal((await send(a.conversation_id, "hi")).messages.length, 0);
assert.equal((await start("B")).messages.length, 0);
assert.equal((await send(pre.conversation_id, "yes")).messages.length, 0);
assert(!writes.some(([id]) => id === "E"));
assert.equal((await start("B", "other-tenant")).messages.length, 1);
assert.equal(writes.filter(([id]) => id === "A").length, 1);
setup("C", "9000000022");
const c = await start("C");
assert.match(
  (await send(c.conversation_id, "How much will I owe?")).messages[0].text,
  /1,499/,
);
const { dates, istDate } = await import("../src/understand.ts");
const slot =
  dates(Date.now()).find((d) => d > istDate(Date.now())) + " evening";
await send(c.conversation_id, slot);
fail = "reject";
assert.match(
  (await send(c.conversation_id, "yes")).messages[0].text,
  /rejected/i,
);
fail = "";
await send(c.conversation_id, "No, don't schedule that");
await send(c.conversation_id, "yes");
assert.equal(attempts.filter((x) => x.id === "C").length, 1);
assert.equal(writes.filter(([id]) => id === "C").length, 0);
setup("D", "9000000033");
const d = await start("D");
await send(d.conversation_id, slot);
fail = "lost";
await send(d.conversation_id, "yes");
await send(d.conversation_id, "yes");
assert.equal(attempts.filter((x) => x.id === "D").length, 1);
assert.equal(writes.filter(([id]) => id === "D").length, 1);
console.log(
  "PASS packaged eval APIs, tenant isolation, shared STOP, COD, rejected booking and dropped response",
);
