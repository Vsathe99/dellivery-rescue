import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
delete process.env.GEMINI_API_KEY;
const { env, request } = await import("../local.mjs");
const { privateKey, publicKey } = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});
env.PILOT_RUNNER_PUBLIC_KEY = publicKey
  .export({ format: "der", type: "spki" })
  .toString("base64");
let now = Date.parse("2026-12-22T10:00:00+05:30");
Date.now = () => now;
const min = 60000;
const shipments = {},
  writes = [],
  data = [],
  pages = [];
const address = { line1: "11 Private Road", pincode: "411021", city: "Pune" };
let tenants = 0,
  lost = false;
function add(i, language = "en") {
  const awb = "ABCAWB" + String(i).padStart(6, "0");
  const n = {
    awb,
    ndr_id: "Event" + i,
    brand: "Fixture",
    cod_amount: 1499,
    customer: {
      preferred_language: language,
      phone: "9000000" + String(i).padStart(3, "0"),
    },
    address,
    items: [{ name: "Sneakers" }],
    reason_code: "CUSTOMER_NOT_REACHABLE",
    attempted_at: new Date(now - 5000).toISOString(),
  };
  data.push(n);
  shipments[awb] = {
    awb,
    status: "NDR",
    payment_mode: "COD",
    address,
    opted_out: false,
    timeline: [],
  };
  return n;
}
for (let i = 0; i < 2000; i++) add(i, ["en", "ta", "hi", "hinglish"][i % 4]);
const pilotKey = "test-key-not-for-logging";
globalThis.fetch = async (url, opts) => {
  const u = new URL(url);
  assert.equal(u.hostname, "d2fx6o52qv8n2b.cloudfront.net");
  if (u.pathname === "/v1/sandbox/tenants") {
    tenants++;
    return Response.json({ api_key: pilotKey });
  }
  assert.equal(opts.headers.Authorization, "Bearer " + pilotKey);
  if (u.pathname === "/v1/sandbox/ndr") return Response.json(add(104));
  if (u.pathname === "/v1/ndr") {
    if (u.searchParams.has("awb"))
      return Response.json({
        data: data.filter((x) => x.awb === u.searchParams.get("awb")),
      });
    const page = +u.searchParams.get("page");
    pages.push(page);
    return Response.json({
      data: data.slice((page - 1) * 50, page * 50),
      next_page: page * 50 < data.length ? page + 1 : null,
    });
  }
  const [, v, kind, id, action] = u.pathname.split("/");
  assert.equal(kind, "shipments");
  const s = shipments[id];
  if (action) {
    assert(opts.headers["Idempotency-Key"]);
    writes.push(action);
    if (action === "reattempt") {
      s.next_attempt = JSON.parse(opts.body);
      s.status = "REATTEMPT_SCHEDULED";
    }
    if (action === "opt-out") s.opted_out = true;
    s.timeline.push({ event: action });
    if (!lost) {
      lost = true;
      throw Error("dropped reschedule response");
    }
  }
  return Response.json(s);
};
const root = "https://test.invalid";
const cookie = async () =>
  (await request(new Request(root))).headers.get("set-cookie").split(";")[0];
const a = await cookie(),
  b = await cookie();
const tick = async (status = 200) => {
  const sig = sign("sha256", Buffer.from("pilot-tick-v1:" + now), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64");
  const res = await request(
    new Request(root + "/api/pilot/tick", {
      method: "POST",
      headers: { "X-Pilot-Time": String(now), "X-Pilot-Signature": sig },
    }),
  );
  assert.equal(res.status, status);
  return res.json();
};
const post = async (path, body = {}, visitor = a, status = 200) => {
  const res = await request(
    new Request(root + path, {
      method: "POST",
      headers: { cookie: visitor, "X-Desk": "1", "X-Chat": "1" },
      body: JSON.stringify({ source: "sandbox", ...body }),
    }),
  );
  const json = await res.json();
  assert.equal(res.status, status, path + " " + (json.error || ""));
  assert(!JSON.stringify(json).includes(pilotKey));
  return json;
};
const list = () => post("/ops/list"),
  detail = (id, who) => post("/ops/detail", { id }, who);
const open = (shipment) => post("/chat/open", { shipment });
const send = (shipment, s, text) =>
  post("/chat/send", { shipment, version: s.version, text });
await post("/api/pilot/tick", {}, a, 403);
assert.equal(tenants, 0);

for(let i=0;i<14;i++){await tick();now+=16*1000}
const r=await list()
assert.equal(r.rows.length,2000)
assert.equal(pages.length,40)
assert.equal(r.sync.scans,1)
assert.equal(new Set(r.rows.map(x=>x.id)).size,2000)
now+=35*min
const late=await tick()
assert.equal(late.reminders,2000)
now+=min
assert.equal((await tick()).reminders,2000)
now+=60*min
assert.equal((await tick()).expired,2000)
assert.equal(writes.length,0)
console.log("PASS 40 pages, 2000 shipments, 2000 unique reminders, 2000 timeouts, zero writes",writes.length)
