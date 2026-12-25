import { randomBytes } from "node:crypto";
import type { Store } from "./store.ts";
import { Failure, type Shipment, type Ndr, type Language } from "./types.ts";
import type { Transport } from "./tms.ts";
import { Tms, origin } from "./tms.ts";
export const cases = [
  [
    "CUSTOMER_NOT_REACHABLE",
    "boAt",
    "Wireless headphones",
    "Missed delivery",
    1499,
  ],
  [
    "ADDRESS_ISSUE",
    "The Souled Store",
    "Everyday sneakers",
    "Address incomplete",
    2199,
  ],
  ["COD_NOT_READY", "Noise", "Smartwatch", "Cash unavailable", 1799],
  [
    "FUTURE_DELIVERY_REQUESTED",
    "Wildcraft",
    "Travel backpack",
    "New date requested",
    1299,
  ],
  ["CUSTOMER_REFUSED", "Wakefit", "Lounge chair", "Parcel refused", 3999],
] as const;
export const token = () => randomBytes(24).toString("base64url");
export type Label = {
  index: number;
  awb: string;
  brand: string;
  amount: number;
  product: string;
};
type Sim = { n: Ndr; sh: Shipment; keys: string[] };
export class Demo {
  store: Store;
  key?: string;
  fetcher: Transport;
  constructor(store: Store, key?: string, fetcher: Transport = fetch) {
    this.store = store;
    this.key = key;
    this.fetcher = fetcher;
    store.db.exec(
      "CREATE TABLE IF NOT EXISTS simulated(awb TEXT PRIMARY KEY,data TEXT)",
    );
  }
  async create(index: number, lang: Language) {
    if (!Number.isInteger(index) || !cases[index])
      throw new Failure(400, "invalid_case");
    const [reason, brand, product, , amount] = cases[index];
    if (this.key) {
      const t = new Tms(this.key, this.store, { fetch: this.fetcher });
      await t.reserve();
      const res = await this.fetcher(origin + "/sandbox/ndr", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + this.key,
          "Content-Type": "application/json",
          "Idempotency-Key": token(),
        },
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          reason_code: reason,
          language: lang,
          customer_name: "Demo",
        }),
      });
      if (!res.ok) throw new Failure(503, "sandbox_unavailable");
      const n = (await res.json()) as Ndr & {
        cod_amount: number;
        items?: { name: string }[];
      };
      if (!n.awb || n.reason_code !== reason)
        throw new Failure(502, "invalid_sandbox_case");
      return {
        key: this.key,
        label: {
          index,
          awb: n.awb,
          brand: n.brand,
          amount: n.cod_amount,
          product: n.items?.[0]?.name ?? "COD parcel",
        },
      };
    }
    const awb = "DLV" + randomBytes(5).toString("hex").toUpperCase();
    const address = {
      city: "Pune",
      line1: "12, Sample Road",
      pincode: "411021",
    };
    const n: Ndr = {
      awb,
      ndr_id: "CASE" + awb,
      brand,
      reason_code: reason,
      customer: { preferred_language: lang },
      address,
    };
    const sh: Shipment = {
      awb,
      status: "NDR",
      address,
      payment_mode: "COD",
      opted_out: false,
      timeline: [],
    };
    this.store.db
      .prepare("INSERT INTO simulated VALUES(?,?)")
      .run(awb, this.store.seal({ n, sh, keys: [] }, awb));
    return {
      key: "offline_" + token(),
      label: { index, awb, brand, product, amount },
    };
  }
  transport: Transport = async (url, init) => {
    const key = (init.headers as Record<string, string>).Authorization;
    if (!key.startsWith("Bearer offline_")) return this.fetcher(url, init);
    const u = new URL(url),
      [, , kind, id, action] = u.pathname.split("/");
    if (kind === "pincodes")
      return Response.json({
        pincode: id,
        valid: true,
        serviceable: id !== "999999",
      });
    const awb = kind === "ndr" ? u.searchParams.get("awb")! : id;
    const row = this.store.db
      .prepare("SELECT data FROM simulated WHERE awb=?")
      .get(awb);
    if (!row) return new Response(null, { status: 404 });
    const sim = this.store.open<Sim>(String(row.data), awb);
    if (kind === "ndr")
      return Response.json({ data: [sim.n], next_page: null });
    if (init.method === "POST") {
      const body = JSON.parse(String(init.body)),
        sh = sim.sh;
      const op = (init.headers as Record<string, string>)["Idempotency-Key"];
      if (!op) return new Response(null, { status: 400 });
      if (!sim.keys.includes(op)) {
        switch (action) {
          case "reattempt":
            sh.next_attempt = { date: body.date, slot: body.slot };
            sh.status = "REATTEMPT_SCHEDULED";
            break;
          case "address":
            sh.address = body;
            break;
          case "opt-out":
            sh.opted_out = true;
            break;
          case "payment-mode":
            sh.payment_mode = "PREPAID_PENDING";
            break;
          case "rto":
            sh.status = "RTO_CONFIRMED";
            break;
          default:
            return new Response(null, { status: 400 });
        }
        sim.keys.push(op);
        sh.timeline!.push({ event: action });
        this.store.db
          .prepare("UPDATE simulated SET data=? WHERE awb=?")
          .run(this.store.seal(sim, awb), awb);
      }
    }
    return Response.json(sim.sh);
  };
}
