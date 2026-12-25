import { Engine } from "../src/engine.ts";
import { Store } from "../src/store.ts";
import type { Ndr, Shipment, Fields } from "../src/types.ts";
export const startTime = Date.parse("2026-12-22T10:00:00+05:30");
export function fake(
  reason = "CUSTOMER_NOT_REACHABLE",
  lang = "en",
  city = "Pune",
  store = new Store(),
) {
  let now = startTime;
  const clock = {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
    },
  };
  const advance = (minutes: number) => {
    now += minutes * 60000;
  };
  const awb = "DEMO01",
    key = "test-tenant";
  const address = { line1: "12, Demo Street", city, pincode: "411021" };
  const n: Ndr = {
    awb,
    ndr_id: "NDR1",
    brand: "Trial",
    customer: { preferred_language: lang, phone: "9100000000" },
    reason_code: reason,
    address,
  };
  const sh: Shipment = {
    awb,
    status: "NDR",
    payment_mode: "COD",
    opted_out: false,
    address,
    timeline: [],
  };
  const requests: { path: string; body?: Fields; id?: string; time: number }[] =
      [],
    effects: string[] = [],
    seen = new Set<string>();
  const faults = {
    drop: 0,
    pre500: 0,
    rate: 0,
    badPin: false,
    unavailable: false,
    deny: false,
    wait: undefined as undefined | (() => Promise<void>),
  };
  const transport = async (url: string, opts: RequestInit) => {
    const path = new URL(url).pathname.slice(3),
      body = opts.body ? JSON.parse(String(opts.body)) : undefined,
      id = (opts.headers as Fields)["Idempotency-Key"];
    requests.push({ path, body, id, time: now });
    if (faults.unavailable) return new Response("", { status: 500 });
    if (faults.rate > 0) {
      faults.rate--;
      return new Response("", { status: 429, headers: { "Retry-After": "2" } });
    }
    if (path === "/ndr") return Response.json({ data: [n], next_page: null });
    if (path.startsWith("/pincodes/")) {
      const pincode = path.split("/").at(-1);
      return Response.json(
        faults.badPin
          ? {}
          : { pincode, valid: true, serviceable: pincode !== "999999" },
      );
    }
    if (!body) return Response.json(sh);
    if (faults.wait) await faults.wait();
    if (faults.deny) return new Response("", { status: 422 });
    if (faults.pre500 > 0) {
      faults.pre500--;
      return new Response("", { status: 500 });
    }
    if (!id) throw Error("missing idempotency key");
    const a = path.split("/").at(-1)!;
    if (!seen.has(id)) {
      seen.add(id);
      effects.push(a);
      if (a === "reattempt") {
        sh.status = "REATTEMPT_SCHEDULED";
        sh.next_attempt = { date: body.date, slot: body.slot };
      } else if (a === "rto") sh.status = "RTO_CONFIRMED";
      else if (a === "opt-out") sh.opted_out = true;
      else if (a === "payment-mode") sh.payment_mode = "PREPAID_PENDING";
      else if (a === "address") sh.address = body;
      else return new Response("", { status: 404 });
      sh.timeline?.push({ event: a });
    }
    if (faults.drop > 0) {
      faults.drop--;
      throw Error("lost response");
    }
    return Response.json(sh);
  };
  const options = { clock, fetch: transport };
  const e = new Engine(store, options);
  const start = async () => (await e.start(awb, key)).conversation_id;
  return {
    e,
    store,
    sh,
    n,
    requests,
    effects,
    advance,
    start,
    clock,
    faults,
    options,
    key,
    awb,
  };
}
