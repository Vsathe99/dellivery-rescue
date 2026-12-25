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
for (let i = 0; i < 104; i++) add(i, ["en", "ta", "hi", "hinglish"][i % 4]);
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
const init = await tick();
assert.equal(init.error, null, JSON.stringify(init));
assert.equal(init.cases, 104);
assert.deepEqual(pages, [1, 2, 3]);
await tick(409);
const first = await list();
assert.equal(first.rows.length, 104);
assert(!JSON.stringify(first).match(/9000000|Private Road|ABCAWB/));
assert(!(await post("/ops/list", { revision: first.revision })).rows);
const ids = Array.from(
  { length: 6 },
  (_, i) => first.rows.find((x) => x.ref === String(i).padStart(6, "0")).id,
);
assert.match((await detail(ids[1])).lines[0].text, /[\u0b80-\u0bff]/);
const c = await open(ids[0]);
assert.equal(c.lines.length, 1);
await post("/chat/open", { shipment: ids[0] }, b, 409);
const c2 = await send(ids[0], c, "tomorrow evening");
assert.equal(c2.phase, "confirm");
assert.match(c2.lines.at(-1).text, /23 Dec/);
const c3 = await send(ids[0], c2, "yes");
assert.equal(c3.result, "reattempt");
assert.equal((await detail(ids[0])).resolved, true);
assert.equal((await detail(ids[0], b)).lines.length, 0);
await send(ids[0], c3, "yes");
assert.deepEqual(writes, ["reattempt"]);
const stopped = await send(ids[1], await open(ids[1]), "STOP");
assert.equal(stopped.phase, "suppressed");
const waiting = await open(ids[2]);
const added = await post("/ops/create");
assert(added.id);
await post("/ops/create", {}, a, 429);
now += 29 * min;
assert.equal((await tick()).cases, 105);
assert.equal(tenants, 1);
assert.equal((await detail(ids[2])).lines.length, 1);
now += min;
const due = await tick();
assert.equal(due.reminders, 103);
assert.equal((await detail(ids[2])).lines.length, 2);
now += 1000;
await tick();
const update = await post("/chat/status", { shipment: ids[2] });
assert.notEqual(update.version, waiting.version);
assert.equal(update.lines.length, 2);
assert.match(update.lines[1].text, /[\u0900-\u097f]/);
const after = await send(ids[2], update, "कल शाम");
assert.equal(after.phase, "confirm");
now += 60 * min;
const closed = await tick();
assert.equal(closed.expired, 102);
assert.equal((await detail(ids[4])).status, "closed");
assert.equal((await detail(ids[4])).lines.length, 2);
assert.equal(
  (await detail(ids[4])).events.filter((x) => x.event === "reminder").length,
  1,
);
assert.equal((await detail(ids[2])).status, "confirm");
assert.equal((await detail(ids[1])).status, "suppressed");
assert.equal((await detail(ids[0])).reminder, null);
assert.deepEqual(writes, ["reattempt", "opt-out"]);
console.log(
  "PASS signed heartbeat, 3 pages, dedup, dashboard isolation, customer consent, TMS recovery, STOP, one reminder, cancellation and expiry",
);
