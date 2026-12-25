import {
  clock,
  Failure,
  type Clock,
  type Ndr,
  type Shipment,
  type Operation,
  type Fields,
} from "./types.ts";
import { Store } from "./store.ts";

export const origin = "https://d2fx6o52qv8n2b.cloudfront.net/v1";
export type Transport = (url: string, opts: RequestInit) => Promise<Response>;
export type Options = {
  clock?: Clock;
  fetch?: Transport;
  trace?: (event: string, tag: string) => void;
};
const transient = (e: unknown) =>
  e instanceof Failure &&
  (e.status >= 500 || e.status === 429 || e.status === 408);
const norm = (s: string) => s?.trim().replace(/\s+/g, " ").toLowerCase();
export function matches(s: Shipment, op: Operation) {
  const b = op.body;
  switch (op.action) {
    case "reattempt":
      return (
        s.status === "REATTEMPT_SCHEDULED" &&
        s.next_attempt?.date === b.date &&
        s.next_attempt.slot === b.slot
      );
    case "address":
      return Object.entries(b).every(
        ([k, v]) => norm(s.address?.[k]) === norm(v),
      );
    case "rto":
      return s.status === "RTO_CONFIRMED";
    case "payment-mode":
      return ["PREPAID_PENDING", "PREPAID"].includes(s.payment_mode);
    case "opt-out":
      return s.opted_out === true;
  }
}
export class Tms {
  #key: string;
  store: Store;
  tenant: string;
  time: Clock;
  transport: Transport;
  trace: (event: string, tag: string) => void;
  constructor(key: string, store: Store, o: Options = {}) {
    this.#key = key;
    this.store = store;
    this.tenant = store.hash("tenant", key);
    this.time = o.clock ?? clock;
    this.transport = o.fetch ?? fetch;
    this.trace = o.trace ?? (() => {});
  }
  async reserve(background = false) {
    for (;;) {
      const delay = this.store.reserve(
        this.tenant,
        this.time.now(),
        background ? 18 : 28,
      );
      if (!delay) return;
      await this.time.sleep(delay);
    }
  }
  async request(
    path: string,
    op?: Operation,
    background = false,
    beforeSend?: () => void,
  ) {
    await this.reserve(background);
    const headers: Fields = { Authorization: "Bearer " + this.#key };
    if (op) {
      headers["Content-Type"] = "application/json";
      headers["Idempotency-Key"] = op.id;
    }
    const label = op?.action ?? path.split(/[/?]/)[1];
    beforeSend?.();
    let r: Response;
    try {
      r = await this.transport(origin + path, {
        method: op ? "POST" : "GET",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(7500),
        body: op ? JSON.stringify(op.body) : undefined,
      });
    } catch (error) {
      if (error instanceof Failure) throw error;
      this.trace("transport_unknown", label);
      throw new Failure(503, "tms_unavailable");
    }
    this.trace("tms_" + r.status, label);
    if (r.status === 429) {
      const h = r.headers.get("Retry-After"),
        now = this.time.now();
      const ms =
        h && /^\d+$/.test(h)
          ? Number(h) * 1000
          : h
            ? Date.parse(h) - now
            : 60000;
      this.store.pause(this.tenant, now + Math.max(500, ms || 1000));
    }
    if (!r.ok) {
      await r.body?.cancel().catch(() => {});
      throw new Failure(r.status, "tms_rejected");
    }
    try {
      return (await r.json()) as any;
    } catch {
      throw new Failure(502, "invalid_response");
    }
  }
  async backoff(i: number) {
    await this.time.sleep(Math.ceil((0.5 + Math.random() / 2) * 500 * 2 ** i));
  }
  async get(path: string, background = false) {
    for (let i = 0; ; i++) {
      try {
        return await this.request(path, undefined, background);
      } catch (e) {
        if (!transient(e) || i >= 3) throw e;
        await this.backoff(i);
      }
    }
  }
  async *pages(status: "open" | "closed" = "open") {
    let page: number | null = 1;
    const seen = new Set<number>();
    while (page !== null) {
      if (!Number.isSafeInteger(page) || page < 1 || seen.has(page))
        throw new Failure(502, "bad_cursor");
      seen.add(page);
      const data = await this.get(
        "/ndr?status=" + status + "&page=" + page + "&per_page=50",
        true,
      );
      if (!Array.isArray(data?.data)) throw new Failure(502, "bad_page");
      yield data.data as Ndr[];
      page = data.next_page;
    }
  }
  async poll() {
    let inserted = 0;
    for await (const page of this.pages()) {
      this.store.tx(() => {
        for (const n of page) {
          if (!n.ndr_id || !n.awb) throw new Failure(502, "invalid_ndr");
          const ref = this.store.hash(this.tenant, n.ndr_id);
          const changes = this.store.db
            .prepare("INSERT OR IGNORE INTO feed VALUES(?,?,?)")
            .run(ref, this.tenant, this.store.seal(n, ref)).changes;
          inserted += Number(changes);
        }
      });
    }
    return inserted;
  }
  async lookup(awb: string): Promise<Ndr> {
    const data = await this.get("/ndr?awb=" + encodeURIComponent(awb));
    if (!Array.isArray(data?.data)) throw new Failure(502, "invalid_ndr");
    const rows = data.data.filter((n: Ndr) => n.awb === awb);
    if (!rows.length) throw new Failure(404, "unknown_shipment");
    if (rows.length !== 1 || !rows[0].ndr_id)
      throw new Failure(409, "ambiguous_ndr");
    return rows[0];
  }
  async shipment(awb: string): Promise<Shipment> {
    const s = await this.get("/shipments/" + encodeURIComponent(awb));
    if (
      !s ||
      s.awb !== awb ||
      typeof s.status !== "string" ||
      typeof s.opted_out !== "boolean" ||
      !s.address
    )
      throw new Failure(502, "invalid_shipment");
    return s;
  }
  async serviceable(pin: string) {
    if (!/^[1-9]\d{5}$/.test(pin)) return false;
    const res = await this.get("/pincodes/" + pin);
    if (
      String(res?.pincode) !== pin ||
      typeof res.serviceable !== "boolean" ||
      typeof res.valid !== "boolean"
    )
      throw new Failure(502, "pincode_unknown");
    return res.valid && res.serviceable;
  }
  // Persist the original payload and key before dispatch. Compare pre-state on every replay.
  async execute(
    awb: string,
    op: Operation,
    save: () => void,
    guard: () => void,
    previousAddress?: Fields,
  ) {
    for (let i = 0; i < 4; i++) {
      const current = await this.shipment(awb);
      if (matches(current, op)) {
        this.trace(op.sent ? "reconciled" : "already_applied", op.action);
        return current;
      }
      // A subsequent customer turn can withdraw consent. At that point allow
      // read-back of a dispatched operation, but never another POST.
      if (op.reconcileOnly) throw new Failure(409, "not_observed");
      const snapshot = this.store.hash(
        current.status,
        current.payment_mode,
        JSON.stringify(current.address),
        JSON.stringify(current.next_attempt),
        String(current.timeline?.length),
      );
      if (op.action !== "opt-out") {
        if (
          current.opted_out ||
          current.status !== "NDR" ||
          current.next_attempt ||
          (op.before && op.before !== snapshot)
        )
          throw new Failure(409, "shipment_changed");
        if (
          op.action === "address" &&
          previousAddress &&
          Object.keys(previousAddress).some(
            (k) => previousAddress[k] !== current.address[k],
          )
        )
          throw new Failure(409, "address_changed");
        if (op.action === "payment-mode" && current.payment_mode !== "COD")
          throw new Failure(409, "payment_conflict");
      }
      op.before = snapshot;
      if (op.attempts >= 6) throw new Failure(409, "manual_review");
      let conflict = false;
      try {
        const res = await this.request(
          "/shipments/" + encodeURIComponent(awb) + "/" + op.action,
          op,
          false,
          () => {
            guard();
            op.attempts++;
            op.sent = true;
            save();
          },
        );
        if (res?.awb === awb && matches(res, op)) return res as Shipment;
      } catch (e) {
        if (
          !transient(e) &&
          !(
            e instanceof Failure &&
            e.status === 409 &&
            e.message === "tms_rejected"
          )
        )
          throw e;
        conflict = e instanceof Failure && e.status === 409;
        if (conflict) op.reconcileOnly = true;
      }
      this.trace("verify_unknown", op.action);
      const after = await this.shipment(awb);
      if (matches(after, op)) {
        this.trace("reconciled", op.action);
        return after;
      }
      if (conflict) throw new Failure(409, "write_conflict");
      await this.backoff(i);
    }
    throw new Failure(503, "unverified_operation");
  }
}
