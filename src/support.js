// The synthetic directory belongs to this encrypted visitor workspace. No phone,
// AWB, account or shipment selector is accepted from the customer client.
async function provision(db, demo) {
  const sequence = Object.keys(db.threads).length;
  const sender = "sample:" + token() + String(4821 + sequence);
  const { key, label } = await demo.create(sequence % cases.length, "en");
  db.directory ??= {};
  db.directory[sender] = { key, label };
  db.sender = sender;
  db.version = token();
}
function summary(store, t, detail = false) {
  const s = store.get(t.id),
    events = store.history(t.id),
    last = t.lines.at(-1);
  const verified = events.findLast((e) => e.event === "verified");
  return {
    id: s.id,
    ref: s.awb.slice(-6),
    product: t.label.product,
    brand: s.brand,
    amount: s.amount,
    index: t.label.index,
    issue: cases[t.label.index][3],
    reasonCode: s.reason,
    channel: "web",
    lang: s.lang,
    mode: "local",
    payment: s.payment,
    started: s.started,
    latest: last?.at ?? s.started,
    status: t.archived ? "archived" : s.phase,
    archived: !!t.archived,
    preview: last ? redact(last).slice(0, 105) : "",
    outcome: s.result,
    reason: s.why,
    possibleReason: s.suggestedReason,
    causes: s.causes,
    contacted: t.lines.some((m) => m.side === "agent"),
    replied: s.inbound > 0,
    resolved:
      !!verified && !s.op && !s.proposal && !s.follow && s.phase === "done",
    resolvedAt: verified?.at,
    pending: !!s.op || !!s.opt,
    ...(detail
      ? {
          version: t.version,
          lines: t.lines.map((m) => ({
            side: m.side,
            text: redact(m),
            at: m.at,
          })),
          events,
          proposal: s.proposal?.action,
          slot:
            s.proposal?.action === "reattempt"
              ? s.proposal.body.date + " " + s.proposal.body.slot
              : undefined,
        }
      : {}),
  };
}
function snapshot(store) {
  const d = store.data,
    t = d.threads[d.active];
  if (!t)
    return {
      suffix: d.sender?.slice(-4),
      version: d.version,
      lines: [],
      phase: "new",
      lang: "en",
    };
  const s = store.get(t.id);
  const silent = s.phase === "suppressed" || s.phase === "closed";
  return {
    suffix: d.sender.slice(-4),
    version: d.version,
    lines: t.lines,
    phase: s.phase,
    responseMode: s.modelStatus === "gemini" ? "gemini" : "local",
    lang: s.lang,
    shipment: silent
      ? undefined
      : {
          index: t.label.index,
          brand: s.brand,
          ref: s.awb.slice(-4),
          item: s.item ?? t.label.product,
          amount: s.amount,
          city: s.address.city,
          payment: s.payment,
        },
    result: s.result,
    proposal: s.proposal?.action,
    booked: s.booked,
  };
}
async function support(env, scope, path, b) {
  if (
    ![
      "/chat/open",
      "/chat/send",
      "/chat/new",
      "/chat/status",
      "/ops/list",
      "/ops/detail",
    ].includes(path)
  )
    throw new Failure(404, "unknown_path");
  const readonly = ["/chat/status", "/ops/list", "/ops/detail"].includes(path);
  return withScope(
    env,
    scope,
    path === "/chat/open" || path === "/ops/list",
    readonly,
    async (store, rev, persist) => {
      const d = store.data,
        demo = new Demo(store),
        engine = new Engine(store, {
          fetch: demo.transport,
          adviser: adviser(env, store),
        });
      if (path === "/ops/list") {
        const revision = String(rev);
        return {
          revision,
          reasons,
          rows:
            b.revision === revision
              ? undefined
              : Object.values(d.threads)
                  .map((t) => summary(store, t))
                  .sort((a, b) => b.latest - a.latest),
        };
      }
      if (path === "/ops/detail") {
        if (!Object.hasOwn(d.threads, b.id))
          throw new Failure(404, "missing_case");
        return summary(store, d.threads[b.id], true);
      }
      if (path === "/chat/open" && !d.sender) await provision(d, demo);
      if (path === "/chat/open" || path === "/chat/status")
        return snapshot(store);
      let t = d.threads[d.active];
      const stopping = typeof b.text === "string" && u.stop(u.clean(b.text));
      if (
        !d.sender ||
        (b.version !== d.version &&
          (!stopping ||
            b.account !== d.sender.slice(-4) ||
            path !== "/chat/send"))
      )
        throw new Failure(409, "stale");
      if (path === "/chat/new") {
        if (t) {
          if (store.get(t.id).op) throw new Failure(409, "pending");
          if (Object.keys(d.threads).length >= 20)
            throw new Failure(429, "demo_limit");
          t.archived = true;
          store.log(t.id, Date.now(), "demo_replaced");
          delete d.active;
          await provision(d, demo);
        }
        return snapshot(store);
      }
      if (
        typeof b.text !== "string" ||
        !u.clean(b.text) ||
        b.text.length > 1200
      )
        throw new Failure(400, "invalid_text");
      const raw = u.clean(b.text);
      const entry = d.directory[d.sender];
      if (!entry) throw new Failure(404, "unknown_sender");
      if (!t) {
        const { key, label } = entry;
        const id = (await engine.start(label.awb, key)).conversation_id;
        const s = engine.require(id);
        s.item = label.product;
        s.amount = label.amount;
        s.lang = u.language(raw, "en");
        s.opener = "";
        s.last = "";
        store.save(s, Date.now(), "identity_matched");
        d.active = id;
        t = d.threads[id] = { id, label, lines: [] };
      }
      const s = engine.require(t.id);
      if (s.phase === "suppressed" || (s.phase === "closed" && !stopping))
        return snapshot(store);
      if (!stopping && t.lines.length >= 120)
        throw new Failure(429, "demo_limit");
      const sensitive =
        /(?:\d[\s()+-]*){10}|\botp\b|\bcvv\b|upi pin|card number|@\S+/i.test(
          raw,
        );
      const text = sensitive ? "[Sensitive message hidden]" : raw;
      const line = {
        side: "customer",
        text,
        at: Date.now(),
        masked: s.intent === "address" || u.addressIntent(raw),
      };
      const reply = await engine.message(t.id, raw);
      t.lines.push(line);
      const updated = engine.require(t.id);
      for (const m of reply.messages)
        t.lines.push({
          at: Date.now(),
          side: "agent",
          text: m.text,
          masked: updated.proposal?.action === "address",
        });
      t.version = d.version = token();
      return snapshot(store);
    },
  );
}
