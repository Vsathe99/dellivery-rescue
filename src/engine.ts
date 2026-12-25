import { randomUUID } from "node:crypto";
import {
  type Conversation as Case,
  type Action,
  type Fields,
  type Language,
  type Proposal,
  type Ndr,
  Failure,
  clock,
  reply,
} from "./types.ts";
import { type Options, Tms } from "./tms.ts";
import { Store } from "./store.ts";
import { say, opener, when, type CopyKey } from "./copy.ts";
import * as u from "./understand.ts";
import { assist, limit } from "./help.ts";
import { advise, type Adviser, type Plan } from "./gemini.ts";
import {
  boundaryReply,
  remember,
  moreHelp,
  keepContext,
  empathize,
} from "./dialogue.ts";
import { predict } from "./model.ts";

const create = (action: Action, body: Fields, at: number): Proposal => ({
  id: randomUUID(),
  action,
  body,
  at,
});
const operation = (p: Proposal) => ({
  ...p,
  sent: false,
  attempts: 0,
  retryAt: p.at,
});
const languages = ["en", "hi", "hinglish", "ta"];
export class Engine {
  store: Store;
  options: Options & { adviser?: Adviser };
  locks = new Map<string, Promise<void>>();
  constructor(store: Store, options: Options & { adviser?: Adviser } = {}) {
    this.store = store;
    this.options = options;
  }
  now() {
    return (this.options.clock ?? clock).now();
  }
  client(key: string, id: string) {
    return new Tms(key, this.store, {
      ...this.options,
      trace: (e, t) => this.store.log(id, this.now(), e, t),
    });
  }
  async serial<T>(ref: string, fn: () => Promise<T>) {
    const prev = this.locks.get(ref);
    let release!: () => void;
    const current = new Promise<void>((r) => {
      release = r;
    });
    this.locks.set(ref, current);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(ref) === current) this.locks.delete(ref);
    }
  }
  require(id: string) {
    const s = this.store.get(id);
    if (!s) throw new Failure(404, "unknown_conversation");
    return s;
  }
  async start(awb: string, key: string, seed?: Ndr) {
    if (
      typeof key !== "string" ||
      !/^[\x21-\x7e]{1,512}$/.test(key) ||
      typeof awb !== "string" ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(awb)
    )
      throw new Failure(400, "invalid_input");
    const tenant = this.store.hash("tenant", key);
    return this.serial(this.store.hash(tenant, awb), async () => {
      const id = randomUUID(),
        t = this.client(key, id);
      if (seed && (seed.awb !== awb || !seed.ndr_id))
        throw new Failure(409, "wrong_shipment");
      const n = seed ?? (await t.lookup(awb)),
        sh = await t.shipment(awb);
      const contact = this.store.hash(
        tenant,
        n.customer?.phone?.replace(/\D/g, "").slice(-10) || awb,
      );
      if (sh.opted_out) this.store.block(contact);
      const existing = this.store.find(this.store.hash(tenant, awb, n.ndr_id));
      const blocked =
        this.store.blocked(contact) || sh.status !== "NDR" || !!sh.next_attempt;
      if (existing) {
        const old = this.require(existing);
        return {
          conversation_id: existing,
          ...reply(blocked || old.phase !== "waiting" ? "" : old.opener),
        };
      }
      const previous = this.store.current(tenant, awb);
      if (previous) {
        if (previous.op) throw new Failure(409, "unresolved_operation");
        previous.proposal = undefined;
        previous.phase = "closed";
        this.store.save(previous, this.now(), "superseded");
      }
      const pref = n.customer?.preferred_language ?? "";
      const lang = languages.includes(pref) ? (pref as Language) : "en";
      const opening = blocked
        ? ""
        : opener(lang, n.reason_code, !languages.includes(pref));
      const attempted = n.attempted_at
        ? Date.parse(n.attempted_at)
        : this.now();
      this.store.log(
        id,
        Number.isFinite(attempted) ? attempted : this.now(),
        "delivery_failed",
        /^[A-Z_]+$/.test(n.reason_code) ? n.reason_code : "unknown",
      );
      const s: Case = {
        id,
        tenant,
        key,
        awb,
        ndr: n.ndr_id,
        contact,
        reason: n.reason_code,
        brand: n.brand,
        lang,
        address: sh.address,
        payment: sh.payment_mode,
        amount:
          typeof n.cod_amount === "number" &&
          Number.isFinite(n.cod_amount) &&
          n.cod_amount > 0
            ? n.cod_amount
            : undefined,
        started: this.now(),
        phase: blocked ? "closed" : "waiting",
        inbound: 0,
        reminded: false,
        draft: {},
        why: "unknown",
        causes: [],
        misses: 0,
        opener: opening,
        last: opening,
      };
      this.store.save(
        s,
        this.now(),
        blocked ? "start_blocked" : "opened",
        lang,
      );
      return { conversation_id: id, ...reply(opening) };
    });
  }
  async message(id: string, text: string) {
    if (typeof text !== "string" || text.length > 2048 || !text.trim())
      throw new Failure(400, "invalid_text");
    const initial = this.require(id),
      raw = u.clean(text);
    const stopping = u.stop(raw);
    // Persist consent revocation before waiting for an in-flight request.
    if (stopping && !this.store.blocked(initial.contact)) {
      this.store.tx(() => {
        this.store.block(initial.contact);
        this.store.db
          .prepare("INSERT OR IGNORE INTO stops VALUES(?,?,?)")
          .run(id, randomUUID(), this.now());
        this.store.log(id, this.now(), "suppression_requested");
      });
    }
    return this.serial(
      this.store.hash(initial.tenant, initial.awb),
      async () => {
        const s = this.require(id);
        if (stopping && this.store.stop(id)) {
          s.lang = u.language(raw, s.lang);
          s.modelStatus = "local";
          s.memory = [];
          delete s.preference;
          delete s.recapAt;
          this.prepareStop(s);
          await this.commit(s, true);
          return reply(say(s.lang, "stop"));
        }
        if (this.store.blocked(s.contact) || s.phase === "suppressed") {
          if (
            s.opt?.retryAt !== undefined &&
            (stopping || this.now() >= s.opt.retryAt)
          ) {
            try {
              await this.commit(s, true);
            } catch {
              /* stay silent while suppression sync is pending */
            }
          }
          return reply("");
        }
        if (s.op && s.phase === "writing") {
          // Never dispatch an old request while processing a new customer turn.
          s.inbound++;
          s.modelStatus = "local";
          s.lang = u.language(raw, s.lang);
          s.follow = s.preference = s.recapAt = undefined;
          if (!s.op.sent) return reply(this.retire(s, "withdrawn"));
          s.op.reconcileOnly = true;
          this.store.save(s, this.now(), "reconcile_only", s.op.action);
          const result = await this.commit(s);
          return reply(this.store.blocked(s.contact) ? "" : result);
        }
        if (s.phase === "closed") return reply("");
        if (s.phase === "done" && u.yes(raw) && !s.item) return reply("");
        if (
          s.phase === "confirm" &&
          s.proposal &&
          /^(?:yes|ok|okay|haan|हाँ|சரி)\s*\?+$/i.test(raw)
        )
          return reply(s.last);
        const privateTurn =
          s.intent === "address" ||
          u.addressIntent(raw) ||
          s.proposal?.action === "address";
        const hint = await advise(this.options.adviser, s, raw);
        if (this.store.blocked(s.contact)) return reply("");
        const plan = hint.plan;
        s.modelStatus = hint.status;
        if (!["private", "local"].includes(hint.status))
          this.store.log(s.id, this.now(), "model_response", hint.status);
        s.lang = u.language(raw, plan?.language ?? s.lang);
        if (
          plan &&
          s.lang === "en" &&
          plan.language === "hinglish" &&
          /\b(?:se|bhi|mere|mein|mera|ki|hai|nahi|ko|par|kar|mila)\b/i.test(raw)
        )
          s.lang = "hinglish";
        s.inbound++;
        this.store.save(s, this.now(), "customer_turn", s.lang);
        const priorText = s.last;
        const prior = s.proposal,
          reasonCount = s.causes.length;
        const priority = u.priority(raw);
        const replacement = u.replacementRequest(raw, this.now());
        const boundary = priority
          ? undefined
          : boundaryReply(s, replacement ?? raw, this.now());
        if (!boundary && !priority) keepContext(s, raw, this.now());
        const resume =
          s.recapAt &&
          this.now() - s.recapAt < 5 * 60000 &&
          u.yes(raw) &&
          !s.proposal &&
          s.preference &&
          this.now() - s.preference.at < 30 * 60000;
        s.recapAt = undefined;
        // A recap never grants consent. Even an affirmative answer can only create a fresh proposal.
        const answer =
          resume || priority || replacement
            ? undefined
            : (boundary ??
              moreHelp(s, raw, this.now(), plan) ??
              assist(s, raw, this.now()));
        if (answer && prior && !s.proposal)
          this.store.log(s.id, this.now(), "proposal_revoked", prior.action);
        if (answer && s.causes.length > reasonCount)
          this.store.log(s.id, this.now(), "customer_reason", s.causes.at(-1));
        const out =
          resume && s.preference
            ? this.schedule(s, {
                date: s.preference.date,
                slot: s.preference.slot,
                ambiguous: false,
                exact: false,
              })
            : answer
              ? answer === say(s.lang, "commercial")
                ? this.ask(s, "commercial")
                : answer === say(s.lang, "redirect")
                  ? this.ask(s, "redirect")
                  : this.send(s, answer, "assistance")
              : await this.handle(
                  s,
                  replacement ?? raw,
                  priority || replacement ? undefined : plan,
                );
        if (
          plan &&
          plan.reason !== "unknown" &&
          s.proposal?.action === "rto" &&
          s.why === "unknown" &&
          !u.negated(raw)
        ) {
          s.suggestedReason = plan.reason;
          this.store.log(s.id, this.now(), "possible_reason", plan.reason);
        }
        const response =
          priorText === out ? out : empathize(s, plan, out, priorText);
        s.last = response;
        remember(
          s,
          raw,
          plan,
          answer ? "answered" : "asked",
          privateTurn,
          this.now(),
        );
        this.store.save(s, this.now(), "turn_complete", s.phase);
        if (this.store.blocked(s.contact) && out !== say(s.lang, "wrong"))
          return reply("");
        return reply(response);
      },
    );
  }
  prepareStop(s: Case) {
    const pending = this.store.stop(s.id);
    if (!pending) return;
    s.phase = "suppressed";
    s.proposal = undefined;
    s.follow = undefined;
    if (s.op) {
      this.store.log(s.id, this.now(), "retry_cancelled", s.op.action);
      s.op = undefined;
    }
    s.draft = {};
    s.intent = undefined;
    s.opt ??= operation({
      action: "opt-out",
      id: String(pending.opid),
      body: {},
      at: Number(pending.at),
    });
    this.store.save(s, this.now(), "opt_out_requested");
    this.store.db.prepare("DELETE FROM stops WHERE id=?").run(s.id);
  }
  send(s: Case, text: string, event: string, tag = "") {
    s.last = text;
    this.store.save(s, this.now(), event, tag);
    return text;
  }
  recover(s: Case, reason: string) {
    s.phase = reason === "no_reply" ? "closed" : s.op ? "writing" : "collect";
    s.proposal = undefined;
    s.draft = {};
    s.intent = undefined;
    s.follow = undefined;
    s.misses = 0;
    return this.send(s, limit(s, reason), "boundary", reason);
  }
  ask(s: Case, key: CopyKey, extra = "") {
    s.phase = "collect";
    s.proposal = undefined;
    if (
      [
        "clarify",
        "redirect",
        "pin",
        "line",
        "landmark",
        "slot",
        "invalid",
        "dates",
      ].includes(key)
    ) {
      if (s.last === say(s.lang, key) + extra) s.misses++;
      else s.misses = 0;
      if (s.misses >= 2) return this.recover(s, "clarification_limit");
    }
    return this.send(s, say(s.lang, key) + extra, "asked", key);
  }
  propose(s: Case, action: Action, b: Fields) {
    s.phase = "confirm";
    s.proposal = create(action, b, this.now());
    if (action === "reattempt")
      this.store.log(s.id, this.now(), "slot_offered", b.date + " " + b.slot);
    s.intent = action;
    const l = s.lang;
    const text =
      action === "reattempt"
        ? say(l, "confirmDate") + " — " + when(l, b) + "?"
        : action === "address"
          ? say(l, "confirmAddress") +
            " — " +
            [b.line1, b.landmark, b.city, b.pincode].join(", ") +
            "?"
          : s.item && action === "payment-mode"
            ? say(l, "demoPay")
            : say(l, action === "rto" ? "confirmReturn" : "confirmPay");
    return this.send(
      s,
      action === "rto" && s.why === "unknown"
        ? text + " " + say(l, "optionalReason")
        : text,
      "proposed",
      action,
    );
  }
  schedule(s: Case, t: ReturnType<typeof u.timing>) {
    if (s.result === "reattempt") return this.recover(s, "amendment");
    if (s.payment === "PREPAID_PENDING")
      return this.recover(s, "pending_payment");
    if (s.intent !== "reattempt") s.draft = {};
    s.intent = "reattempt";
    const b = s.draft,
      allowed = u.dates(this.now());
    if (t.date) b.date = t.date;
    if (t.slot) b.slot = t.slot;
    if (t.exact) {
      delete b.slot;
      return this.ask(s, "slot");
    }
    if (!b.date) return this.ask(s, "dates", " — " + allowed.join(", "));
    if (!allowed.includes(b.date) || u.elapsed(b.date, b.slot, this.now())) {
      delete b.date;
      return this.ask(s, "invalid", " " + allowed.join(", "));
    }
    if (!b.slot) return this.ask(s, "slot");
    return this.propose(s, "reattempt", {
      date: b.date,
      slot: b.slot,
      note: "Confirmed via Dellivery chat",
    });
  }
  async address(s: Case, raw: string) {
    if (s.intent !== "address") s.draft = {};
    s.intent = "address";
    const b = u.extractAddress(raw, s.draft, s.address);
    s.draft = b;
    if (
      !b.city ||
      b.city.toLowerCase() !== s.address.city?.toLowerCase() ||
      /different city|another city|moved to|shifted to/i.test(raw)
    )
      return this.recover(s, "city_review");
    if (b.pincode !== undefined && !/^[1-9]\d{5}$/.test(b.pincode)) {
      delete b.pincode;
      return this.ask(s, "pin");
    }
    if (
      !b.line1 ||
      !/\d/.test(b.line1) ||
      !/\p{L}/u.test(b.line1) ||
      b.line1.length < 5
    )
      return this.ask(s, "line");
    if (!b.landmark) return this.ask(s, "landmark");
    if (!b.pincode) return this.ask(s, "pin");
    if (
      b.line1.length > 180 ||
      b.landmark.length > 100 ||
      /[<>]|https?:|\d{9}/i.test(b.line1 + b.landmark)
    )
      return this.recover(s, "review_address");
    if (s.verifiedPin !== b.pincode) {
      try {
        if (!(await this.client(s.key, s.id).serviceable(b.pincode))) {
          delete b.pincode;
          return this.ask(s, "unserved");
        }
        s.verifiedPin = b.pincode;
      } catch {
        return this.recover(s, "serviceability_unknown");
      }
    }
    return this.propose(s, "address", { ...b });
  }
  async handle(s: Case, raw: string, plan?: Plan): Promise<string> {
    const r = raw.toLowerCase(),
      was = s.proposal;
    if (s.phase === "waiting" || s.phase === "done") s.phase = "collect";
    const why = u.cause(raw);
    if (why && !s.causes.includes(why)) {
      s.causes.push(why);
      if (s.why === "unknown" || why !== "changed_mind") s.why = why;
      this.store.log(s.id, this.now(), "customer_reason", why);
    }
    if (u.wrongRecipient(r)) {
      this.store.block(s.contact);
      s.proposal = s.intent = s.follow = s.preference = undefined;
      s.draft = {};
      s.phase = "closed";
      return this.send(s, say(s.lang, "wrong"), "wrong_recipient");
    }
    if (
      /human|supervisor|speak (?:with|to)|talk to|support team|real person|agent se|इंसान|बात करनी|மனிதர்/i.test(
        r,
      )
    )
      return this.recover(s, "human_requested");
    if (u.abusive(r)) {
      s.phase = "closed";
      s.proposal = undefined;
      return this.send(s, say(s.lang, "abuse"), "close_politely");
    }
    if (u.offTopic(r)) {
      s.draft = {};
      s.intent = s.follow = s.preference = undefined;
      return this.ask(s, "redirect");
    }
    if (
      /discount|refund|free delivery|cashback|coupon|off\b.*(?:price|accept)|छूट|रिफंड|मुफ्त|இலவச|தள்ளுபடி|பணத்தைத் திருப்பி/.test(
        r,
      )
    )
      return this.ask(s, "commercial");
    if (/^(?:english|hinglish|hindi|tamil|हिंदी|தமிழ்)$/.test(r))
      return this.ask(
        s,
        (s.reason in
        {
          CUSTOMER_REFUSED: 1,
          ADDRESS_ISSUE: 1,
          COD_NOT_READY: 1,
          FUTURE_DELIVERY_REQUESTED: 1,
          CUSTOMER_NOT_REACHABLE: 1,
        }
          ? s.reason
          : "redirect") as CopyKey,
      );
    if (why === "visit_disputed") return this.recover(s, "visit_dispute");
    if (
      was?.action === "rto" &&
      !u.yes(r) &&
      !u.no(r) &&
      !u.negated(r) &&
      !u.reject(r) &&
      !u.payment(r) &&
      !u.addressIntent(r) &&
      !u.timing(r, this.now()).date &&
      /^(?:skip|duplicate(?: order)?|late(?: delivery)?|price|deri|keemat|देरी|कीमत|दोहरा ऑर्डर|தாமதம்|விலை|இரட்டை ஆர்டர்)[.!। ]*$/.test(
        r,
      )
    ) {
      return this.propose(s, "rto", { reason: why ?? was.body.reason });
    }
    if (was && s.phase === "confirm" && u.yes(r)) {
      if (this.now() - was.at > 30 * 60000) {
        if (was.action === "reattempt")
          return this.schedule(s, u.timing("", this.now()));
        return this.propose(s, was.action, was.body);
      }
      if (
        was.action === "reattempt" &&
        (!u.dates(this.now()).includes(was.body.date) ||
          u.elapsed(was.body.date, was.body.slot, this.now()))
      )
        return this.schedule(s, u.timing("", this.now()));
      s.op = operation(was);
      s.phase = "writing";
      s.proposal = undefined;
      this.store.save(s, this.now(), "consent_recorded", was.action);
      return this.commit(s);
    }
    if (was) {
      s.proposal = undefined;
      this.store.log(s.id, this.now(), "proposal_revoked", was.action);
    }
    if (u.no(r) && was) {
      s.draft = {};
      s.intent = undefined;
      s.follow = undefined;
      return this.ask(s, "clarify");
    }
    const time = u.timing(r, this.now());
    if (
      !time.exact &&
      !time.ambiguous &&
      !time.slot &&
      !u.negated(r) &&
      !/(?:not|nahi|mat|except|avoid|नहीं|வேண்டாம்)\b/i.test(r)
    ) {
      if (/\b(?:before lunch|first half|early in the day)\b/i.test(r))
        time.slot = "morning";
      if (/\b(?:after lunch|post lunch|second half)\b/i.test(r))
        time.slot = "afternoon";
      if (/\b(?:after sunset|around sunset)\b/i.test(r)) time.slot = "evening";
      if (
        !time.slot &&
        plan?.topic === "new_attempt" &&
        plan.slot !== "unknown" &&
        !u.reject(r) &&
        !u.payment(r)
      )
        time.slot = plan.slot;
    }
    const slot = !!(time.date || time.slot || time.exact);
    const ret = u.reject(r);
    if (
      /(?:can't|cannot|can not|won't|unable to) (?:do|make|receive|accept|take)|\b(?:not available|not possible)\b|(?:tomorrow|today|morning|evening|afternoon) (?:won't|doesn't|does not|isn't)|(?:कल|आज) नहीं/.test(
        r,
      ) ||
      u.negated(r) ||
      time.ambiguous ||
      /\b(if|maybe|unless|perhaps|agar|shayad)\b|अगर|शायद|ஒருவேளை/.test(r) ||
      (ret && (slot || u.payment(r))) ||
      /\b(?:he|she|they) said\b/.test(r)
    ) {
      s.draft = {};
      s.intent = undefined;
      s.follow = undefined;
      return this.ask(s, "clarify");
    }
    if (ret) {
      s.draft = {};
      s.follow = undefined;
      return this.propose(s, "rto", {
        reason: s.why === "unknown" ? "customer_declined" : s.why,
      });
    }
    if (u.denyOrder(r)) {
      if (/family|brother|sister|bhai|बहन|भाई|வீட்டில்|घर में/.test(r))
        return this.ask(s, "deny");
      return this.propose(s, "rto", { reason: "unrecognized_order" });
    }
    if (u.payment(r)) {
      if (s.payment === "PREPAID_PENDING")
        return this.recover(s, "pending_payment");
      if (s.payment !== "COD" || slot || u.addressIntent(r))
        return this.recover(s, "payment_review");
      return this.propose(s, "payment-mode", { mode: "prepaid" });
    }
    if (
      u.addressIntent(r) ||
      (s.intent === "address" && !slot) ||
      (!slot && s.reason === "ADDRESS_ISSUE" && !s.intent && /\d/.test(r))
    ) {
      if (slot) {
        if (!time.date || !time.slot || time.exact)
          return this.recover(s, "mixed_request");
        s.follow = { date: time.date, slot: time.slot };
        raw = raw.replace(
          /(?:,|\.|;|\band\b)\s*(?:also )?(?:please )?(?:deliver|reschedule|send|come)\b.*$/i,
          "",
        );
      }
      return this.address(s, raw);
    }
    if (s.intent === "address" && slot)
      return this.recover(s, "address_incomplete");
    if (
      slot ||
      /\b(?:reschedule|re-?attempt|redeliver|deliver again|send again|try again|dobara|phir se|still want)\b|फिर से|மீண்டும்/.test(
        r,
      )
    )
      return this.schedule(s, time);
    if (
      u.yes(r) &&
      !s.intent &&
      ["CUSTOMER_NOT_REACHABLE", "FUTURE_DELIVERY_REQUESTED"].includes(s.reason)
    )
      return this.schedule(s, time);
    if (u.no(r)) return this.ask(s, "CUSTOMER_REFUSED");
    if (/cash|नकद|பணம்/.test(r)) return this.ask(s, "COD_NOT_READY");
    if (/^(?:hi|hey|hello|नमस्ते|வணக்கம்)[!. ]*$/.test(r))
      return this.ask(s, "redirect");
    // A model-suggested action can ask for details or propose a change, never commit one.
    if (
      plan?.topic === "new_attempt" ||
      (s.intent === "reattempt" &&
        /^(?:same (?:day|time|slot)|as before|wahi|वही|அதே)/i.test(r))
    )
      return this.schedule(s, time);
    if (plan?.topic === "change_address") {
      s.intent = "address";
      s.draft = {};
      return this.ask(s, "ADDRESS_ISSUE");
    }
    // For payment and return, a model label alone is insufficient to create
    // an actionable proposal. Ask for the customer's own explicit intent.
    if (plan?.topic === "online" && s.payment === "COD")
      return this.ask(s, "COD_NOT_READY");
    if (plan?.topic === "decline" || plan?.topic === "unrecognized")
      return this.ask(s, "CUSTOMER_REFUSED");
    const hint = predict(r);
    if (hint) this.store.log(s.id, this.now(), "local_prediction", hint);
    switch (hint) {
      case "schedule":
        return this.schedule(s, time);
      case "address":
        s.intent = "address";
        return this.ask(s, "ADDRESS_ISSUE");
      case "decline":
        return this.ask(s, "CUSTOMER_REFUSED");
      case "cash":
        return this.ask(s, "COD_NOT_READY");
      case "human":
        return this.recover(s, "human_requested");
      default:
        return this.ask(s, "redirect");
    }
  }
  retire(s: Case, reason: string) {
    const action = s.op?.action;
    s.op =
      s.proposal =
      s.intent =
      s.follow =
      s.preference =
      s.recapAt =
      s.suggestedReason =
        undefined;
    s.draft = {};
    s.phase = s.result ? "done" : "collect";
    this.store.log(s.id, this.now(), "operation_retired", action);
    return this.send(s, limit(s, reason), "boundary", reason);
  }
  async commit(s: Case, opt = false): Promise<string> {
    const op = opt ? s.opt! : s.op!;
    const t = this.client(s.key, s.id);
    let result;
    try {
      if (!opt && !op.sent) {
        const latest = await t.lookup(s.awb);
        if (latest.ndr_id !== s.ndr) throw new Failure(409, "stale_ndr");
      }
      result = await t.execute(
        s.awb,
        op,
        () => this.store.save(s, this.now(), "dispatch", op.action),
        () => {
          if (opt) return;
          if (
            this.store.blocked(s.contact) ||
            s.hold ||
            this.now() - op.at > 60 * 60000
          )
            throw new Failure(409, "stale");
          if (
            op.action === "reattempt" &&
            (!u.dates(this.now()).includes(op.body.date) ||
              u.elapsed(op.body.date, op.body.slot, this.now()))
          )
            throw new Failure(409, "expired");
        },
        s.address,
      );
    } catch (e) {
      if (
        e instanceof Failure &&
        e.status < 500 &&
        ![408, 429].includes(e.status)
      ) {
        delete op.retryAt;
        if (opt) {
          this.store.save(s, this.now(), "suppression_sync_review");
          throw e;
        }
        return this.retire(
          s,
          e.message === "not_observed"
            ? "not_observed"
            : e.message === "tms_rejected" && e.status === 422
              ? "write_rejected"
              : "write_conflict",
        );
      }
      op.retryAt = this.now() + 60000;
      this.store.save(s, this.now(), "write_unverified", op.action);
      throw new Failure(503, "verification_pending");
    }
    if (opt) {
      s.opt = undefined;
      s.phase = "suppressed";
      return this.send(s, "", "opt_out_verified");
    }
    s.op = undefined;
    s.intent = undefined;
    s.draft = {};
    s.result = op.action;
    if (op.action === "reattempt") s.booked = op.body;
    if (op.action === "reattempt")
      this.store.log(
        s.id,
        this.now(),
        "slot_booked",
        op.body.date + " " + op.body.slot,
      );
    if (op.action === "address") s.address = op.body;
    if (op.action === "payment-mode") s.payment = result.payment_mode;
    const suppressed = this.store.blocked(s.contact);
    s.phase = suppressed ? "suppressed" : "done";
    const action = op.action as Exclude<Action, "opt-out">;
    const text = suppressed
      ? ""
      : (action === "payment-mode" && s.item
          ? limit(s, "demo_pay")
          : say(s.lang, action)) +
        (action === "reattempt" ? " — " + when(s.lang, op.body) : "");
    this.send(s, text, "verified", action);
    if (action === "address" && s.follow && !suppressed) {
      const follow = s.follow;
      s.follow = undefined;
      const next = this.schedule(s, {
        date: follow.date,
        slot: follow.slot as "morning" | "evening" | "afternoon",
        ambiguous: false,
        exact: false,
      });
      return text + " " + next;
    }
    return text;
  }
  async tick() {
    const events: { id: string; text: string }[] = [];
    for (const id of this.store.due(this.now())) {
      const c = this.require(id);
      await this.serial(this.store.hash(c.tenant, c.awb), async () => {
        const s = this.require(id);
        try {
          this.prepareStop(s);
          if (s.opt?.retryAt !== undefined && s.opt.retryAt <= this.now())
            await this.commit(s, true);
          if (
            !this.store.blocked(s.contact) &&
            s.op?.retryAt !== undefined &&
            s.op.retryAt <= this.now()
          ) {
            const text = await this.commit(s);
            if (text) events.push({ id, text });
          }
        } catch {
          return;
        }
        if (s.phase !== "waiting") return;
        if (this.store.blocked(s.contact)) {
          s.phase = "suppressed";
          this.store.save(s, this.now(), "reminder_cancelled");
          return;
        }
        if (s.inbound || (s.reminded && this.now() - s.started >= 90 * 60000)) {
          this.recover(s, "no_reply");
          return;
        }
        if (!s.reminded && this.now() - s.started >= 30 * 60000) {
          s.reminded = true;
          const text = this.send(s, say(s.lang, "reminder"), "reminder");
          events.push({ id, text });
        }
      });
    }
    return events;
  }
}
