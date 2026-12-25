// The signed heartbeat can only run due tasks. It accepts no tenant, shipment
// or chat content. Browser reads can catch up an already provisioned feed.
const { Tms: PilotTms, origin: pilotOrigin } = modules["./tms.ts"];
const { opener: pilotOpener, say: pilotSay } = modules["./copy.ts"];
const minute = 60000;
const pq = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
const syncState = (env) =>
  pq(env, "SELECT * FROM pilot_sync WHERE id=1").first();
const bump = (env) =>
  pq(env, "UPDATE pilot_sync SET revision=revision+1 WHERE id=1");

async function pilotTick(env, req) {
  const at = req.headers.get("X-Pilot-Time"),
    sig = req.headers.get("X-Pilot-Signature");
  if (
    !env.PILOT_RUNNER_PUBLIC_KEY ||
    !sig ||
    !/^\d{13}$/.test(at) ||
    Math.abs(Date.now() - Number(at)) > 90000
  )
    throw new Failure(403, "unauthorized");
  const pub = await crypto.subtle.importKey(
    "spki",
    bytes(env.PILOT_RUNNER_PUBLIC_KEY),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  if (
    !(await crypto.subtle
      .verify(
        { name: "ECDSA", hash: "SHA-256" },
        pub,
        bytes(sig),
        enc.encode("pilot-tick-v1:" + at),
      )
      .catch(() => false))
  )
    throw new Failure(403, "unauthorized");
  return wakePilot(env, Number(at));
}
// Node calls this directly inside the container. HTTP callers still require a signature.
export async function wakePilot(env, at = Date.now()) {
  await pq(env, "INSERT OR IGNORE INTO pilot_sync(id) VALUES (1)").run();
  const pulse = await pq(
    env,
    "UPDATE pilot_sync SET pulse=? WHERE id=1 AND (pulse IS NULL OR pulse<?)",
    Number(at),
    Number(at),
  ).run();
  if (!pulse.meta.changes) throw new Failure(409, "replay");
  await pump(env, true);
  const sync = await syncState(env);
  const stats = await pq(
    env,
    "SELECT COUNT(*) AS cases,COUNT(reminder) AS reminders,COUNT(ended) AS expired FROM pilot_inbox",
  ).first();
  return { ...stats, ...pilotStatus(sync) };
}
async function pilotKey(env, record) {
  if (!record?.tenant) throw new Failure(503, "waiting_for_runner");
  return (await open(await secret(env), "pilot-key", record.tenant)).key;
}
function pilotStatus(s) {
  return {
    updated: s?.last_ms || null,
    pulse: s?.pulse || null,
    next: s?.next_ms || null,
    page: s?.cursor || 1,
    scans: s?.scans || 0,
    error: s?.error || null,
    ready: !!s?.tenant,
  };
}
// Background import reserves at most 18 attempts in a rolling minute.
// Keep 10 places for customers and headroom below the sandbox limit of 30.
function pilotTransport(env, background = false, beforePost) {
  return async (url, opts) => {
    const now = Date.now();
    const r = await pq(
      env,
      "INSERT INTO attempts(tenant,at_ms) SELECT 'pilot',? WHERE (SELECT pause_ms FROM pilot_sync WHERE id=1)<=? AND (SELECT COUNT(*) FROM attempts WHERE tenant='pilot' AND at_ms>?)<?",
      now,
      now,
      now - minute,
      background ? 18 : 28,
    ).run();
    if (!r.meta.changes) throw new Failure(429, "pilot_busy");
    if (opts.method === "POST" && beforePost) await beforePost(url);
    const res = await fetch(url, opts);
    if (res.status === 429) {
      const h = res.headers.get("retry-after");
      const until =
        now +
        (h && /^\d+$/.test(h)
          ? Math.max(1, Number(h)) * 1000
          : Math.max(1000, (Date.parse(h) || now + minute) - now));
      await pq(
        env,
        "UPDATE pilot_sync SET pause_ms=max(pause_ms,?) WHERE id=1",
        until,
      ).run();
    }
    return res;
  };
}
function pilotLabel(n) {
  const index = Math.max(
    0,
    cases.findIndex((x) => x[0] === n.reason_code),
  );
  return {
    index,
    product: String(n.items?.[0]?.name || "COD parcel").slice(0, 90),
    amount: Number(n.cod_amount) || 0,
    brand: n.brand,
  };
}
async function insertPage(env, key, events) {
  const aes = await secret(env),
    registry = await suppression(env),
    now = Date.now();
  const rows = [];
  for (const raw of events) {
    if (
      !raw?.awb ||
      !raw.ndr_id ||
      !raw.address ||
      !raw.customer ||
      !raw.brand ||
      !raw.reason_code ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(raw.awb)
    )
      throw new Failure(502, "invalid_feed");
    const {
      awb,
      ndr_id,
      brand,
      reason_code,
      cod_amount,
      address,
      attempted_at,
    } = raw;
    const label = pilotLabel(raw);
    const phone = String(raw.customer.phone || "")
      .replace(/\D/g, "")
      .slice(-10);
    const pref = raw.customer.preferred_language;
    const lang = ["en", "hi", "hinglish", "ta"].includes(pref) ? pref : "en";
    const tenant = JSON.stringify(["tenant", key]);
    const contact = await registry.tag(JSON.stringify([tenant, phone || awb]));
    const id = token(),
      event = await digest(tenant + ":" + ndr_id),
      shipment = await digest(tenant + ":" + awb);
    const attempted = Date.parse(attempted_at) || now;
    const seed = await seal(aes, id + ":seed", {
      awb,
      ndr_id,
      brand,
      reason_code,
      cod_amount,
      address,
      attempted_at,
      customer: { phone, preferred_language: pref },
    });
    // This projection is the only view shared between visitors. No message
    // bodies, addresses, full identifiers or API credentials belong here.
    const info = {
      ...label,
      id,
      ref: awb.slice(-6),
      issue: cases[label.index][3],
      reasonCode: reason_code,
      channel: "web",
      lang,
      unknown: !["en", "hi", "hinglish", "ta"].includes(pref),
      mode: "sandbox",
      payment: raw.payment_mode || "COD",
      started: now,
      latest: now,
      status: "waiting",
      reason: "unknown",
      causes: [],
      contacted: true,
      replied: false,
      resolved: false,
    };
    rows.push([
      id,
      event,
      shipment,
      contact,
      seed,
      now,
      attempted,
      JSON.stringify(info),
      now + 30 * minute,
    ]);
  }
  if (!rows.length) return 0;
  const cmds = [];
  for (let j = 0; j < rows.length; j += 8) {
    const batch = rows.slice(j, j + 8);
    cmds.push(
      pq(
        env,
        "INSERT OR IGNORE INTO pilot_inbox(id,event_key,shipment,contact,seed,opened,attempted,summary,remind_ms) VALUES " +
          batch.map(() => "(?,?,?,?,?,?,?,?,?)").join(","),
        ...batch.flat(),
      ),
    );
  }
  const writes = await env.DB.batch(cmds);
  const added = writes.reduce((a, r) => a + r.meta.changes, 0);
  if (added) {
    await env.DB.batch([
      pq(
        env,
        "UPDATE pilot_inbox AS old SET superseded=?,remind_ms=NULL WHERE superseded IS NULL AND EXISTS (SELECT 1 FROM pilot_inbox AS fresh WHERE fresh.shipment=old.shipment AND fresh.attempted>old.attempted)",
        now,
      ),
      pq(
        env,
        "UPDATE pilot_inbox SET remind_ms=NULL WHERE remind_ms IS NOT NULL AND contact IN (SELECT contact_tag FROM contact_optouts)",
      ),
      bump(env),
    ]);
  }
  return added;
}
async function settleTimers(env, now) {
  // Durable outbox markers. A reminder is a single conditional DB transition,
  // regardless of how many workers or browsers visit the shipment.
  const eligible =
    " answered IS NULL AND superseded IS NULL AND until_ms<=? AND remind_ms<=? AND contact NOT IN (SELECT contact_tag FROM contact_optouts)";
  const rows = await env.DB.batch([
    pq(
      env,
      "UPDATE pilot_inbox SET reminder=?,remind_ms=? WHERE reminder IS NULL AND" +
        eligible,
      now,
      now + 60 * minute,
      now,
      now,
    ),
    pq(
      env,
      "UPDATE pilot_inbox SET ended=?,remind_ms=NULL WHERE ended IS NULL AND reminder IS NOT NULL AND" +
        eligible,
      now,
      now,
      now,
    ),
  ]);
  if (rows.some((r) => r.meta.changes)) await bump(env).run();
}
async function pump(env, signed = false) {
  const now = Date.now(),
    lease = token();
  if (!signed && !(await syncState(env))?.tenant) return;
  const s = await pq(
    env,
    "UPDATE pilot_sync SET lease=?,until_ms=? WHERE id=1 AND until_ms<=? RETURNING *",
    lease,
    now + 90000,
    now,
  ).first();
  if (!s) return;
  let error = s.error,
    next = s.next_ms;
  try {
    await settleTimers(env, now);
    await pq(
      env,
      "UPDATE pilot_inbox SET payload=NULL WHERE payload IS NOT NULL AND touched<? AND retry_ms IS NULL AND until_ms<=?",
      now - 86400000,
      now,
    ).run();
    if (!s.tenant && signed) {
      const res = await fetch(pilotOrigin + "/sandbox/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "rescue-ops-pilot" }),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Failure(503, "tenant_unavailable");
      const key = (await res.json()).api_key;
      if (typeof key !== "string" || !key) throw new Failure(502, "bad_tenant");
      s.tenant = await seal(await secret(env), "pilot-key", { key });
      await pq(
        env,
        "UPDATE pilot_sync SET tenant=? WHERE lease=?",
        s.tenant,
        lease,
      ).run();
    }
    if (!s.tenant) return;
    const key = await pilotKey(env, s);
    const pending = (
      await pq(
        env,
        "SELECT id FROM pilot_inbox WHERE retry_ms<=? AND until_ms<=? ORDER BY retry_ms LIMIT 1",
        now,
        now,
      ).all()
    ).results;
    for (const p of pending)
      await processPilot(env, null, p.id, "retry", {}, key).catch(() => {});
    if (next > now) return;
    const store = new Workspace(await open(null, "", null));
    const t = new PilotTms(key, store, { fetch: pilotTransport(env, true) });
    let page = s.cursor;
    const started = Date.now();
    for (let i = 0; i < 3; i++) {
      const data = await t.get(
        "/ndr?status=open&page=" + page + "&per_page=50",
        true,
      );
      if (
        !Array.isArray(data?.data) ||
        data.data.length > 50 ||
        !(
          data.next_page === null ||
          (Number.isSafeInteger(data.next_page) && data.next_page > page)
        )
      )
        throw new Failure(502, "bad_page");
      await insertPage(env, key, data.data);
      const done = data.next_page === null;
      page = data.next_page ?? 1;
      next = Date.now() + (done ? 180000 : 12000);
      const updated = await pq(
        env,
        "UPDATE pilot_sync SET cursor=?,last_ms=?,scans=scans+?,next_ms=? WHERE id=1 AND lease=?",
        page,
        Date.now(),
        done ? 1 : 0,
        next,
        lease,
      ).run();
      if (!updated.meta.changes) throw new Failure(409, "stale");
      error = null;
      if (done || Date.now() - started > 12000) break;
    }
  } catch (e) {
    error =
      e.status === 429
        ? "rate_limit"
        : e.message === "invalid_feed"
          ? "invalid_feed"
          : "retrying";
    next = Date.now() + (e.status === 429 ? 60000 : 30000);
  } finally {
    await pq(
      env,
      "UPDATE pilot_sync SET lease=NULL,until_ms=0,next_ms=?,error=? WHERE id=1 AND lease=?",
      next,
      error,
      lease,
    ).run();
  }
}

function projectPilot(row, scope) {
  const x = JSON.parse(row.summary);
  const locked = !!row.owner && row.owner !== scope;
  const waiting = !row.answered;
  if (row.suppressed) {
    x.status = "suppressed";
    x.contacted = !!row.answered;
  } else if (row.superseded) x.status = "closed";
  else if (waiting && row.ended) x.status = "closed";
  return {
    ...x,
    locked,
    reminder: row.reminder,
    ended: row.ended,
    superseded: !!row.superseded,
    due: waiting && !row.suppressed ? row.remind_ms : null,
    latest: Math.max(x.latest, row.reminder || 0, row.ended || 0),
    preview: row.suppressed
      ? "Messages stopped"
      : row.superseded
        ? "Newer attempt received"
        : row.ended && waiting
          ? "No reply · follow-up ended"
          : waiting && row.reminder
            ? "Reminder sent"
            : locked
              ? "Private customer conversation"
              : x.replied
                ? "Customer replied"
                : x.issue,
  };
}
const pilotColumns =
  "id,summary,owner,opened,attempted,answered,remind_ms,reminder,ended,superseded,contact IN (SELECT contact_tag FROM contact_optouts) AS suppressed";
function pilotHistory(row, x) {
  const lines = [],
    events = [
      { at: row.attempted, event: "delivery_failed", tag: x.reasonCode },
      { at: row.opened, event: "ingested" },
    ];
  if (!row.suppressed) {
    lines.push({
      at: row.opened,
      side: "agent",
      text: pilotOpener(x.lang, x.reasonCode, x.unknown),
    });
    events.push({ at: row.opened, event: "opened" });
    if (row.reminder) {
      events.push({ at: row.reminder, event: "reminder" });
      lines.push({
        at: row.reminder,
        side: "agent",
        text: pilotSay(x.lang, "reminder"),
      });
    }
  }
  if (row.ended) events.push({ at: row.ended, event: "no_reply" });
  if (row.superseded) events.push({ at: row.superseded, event: "superseded" });
  return { lines, events };
}
function attachTimers(store, row) {
  const d = store.data,
    t = d.threads[d.active],
    s = store.get(t.id);
  if (row.reminder && !s.reminded) {
    t.lines.push({
      at: row.reminder,
      side: "agent",
      text: pilotSay(s.lang, "reminder"),
    });
    s.reminded = true;
    store.save(s, row.reminder, "reminder");
    t.version = d.version = d.version + "-rem";
  }
  if (row.ended && !s.endedAt) {
    s.endedAt = row.ended;
    store.save(s, row.ended, "no_reply");
    t.version = d.version = d.version + "-end";
  }
  return t;
}
function pilotSnapshot(store, row) {
  const d = store.data,
    t = d.threads[d.active];
  if (
    (row.reminder && !store.get(t.id).reminded) ||
    (row.ended && !store.get(t.id).endedAt)
  )
    attachTimers(store, row);
  return { ...snapshot(store), sandbox: true };
}
async function pilotDetail(env, scope, id) {
  const row = await pq(
    env,
    "SELECT " + pilotColumns + ",payload FROM pilot_inbox WHERE id=?",
    id,
  ).first();
  if (!row) throw new Failure(404, "missing_case");
  const info = projectPilot(row, scope);
  const basic = {
    ...info,
    ...pilotHistory(row, info),
    version: id + ":" + info.latest,
  };
  if (info.locked) return { ...basic, lines: [] };
  if (!row.payload) return basic;
  const store = new Workspace(await open(await secret(env), id, row.payload));
  const t = attachTimers(store, row);
  const detail = summary(store, t, true);
  return {
    ...basic,
    events: detail.events,
    lines: detail.lines,
    proposal: detail.proposal,
    slot: detail.slot,
    version: t.version,
  };
}
async function processPilot(env, scope, id, action, b, key) {
  const lease = token(),
    now = Date.now(),
    retry = action === "retry";
  const row = await pq(
    env,
    "UPDATE pilot_inbox SET lease=?,until_ms=? WHERE id=? AND until_ms<=? AND (owner IS NULL OR owner=? OR ?=1) RETURNING *",
    lease,
    now + 90000,
    id,
    now,
    scope,
    retry ? 1 : 0,
  ).first();
  if (!row) throw new Failure(409, "busy_or_private");
  let changed = false,
    store,
    t;
  const aes = await secret(env);
  const blocked = async () =>
    !!(await pq(
      env,
      "SELECT 1 AS blocked FROM contact_optouts WHERE contact_tag=?",
      row.contact,
    ).first());
  const persist = async () => {
    const d = store.data,
      s = store.get(t.id),
      x = summary(store, t);
    const info = {
      ...JSON.parse(row.summary),
      ...x,
      id,
      mode: "sandbox",
      preview: "",
    };
    // No free-form text leaves the encrypted record.
    const payload = await seal(aes, id, d);
    const save = await pq(
      env,
      "UPDATE pilot_inbox SET payload=?,owner=?,touched=?,summary=?,answered=?,remind_ms=?,retry_ms=? WHERE id=? AND lease=?",
      payload,
      row.owner,
      Date.now(),
      JSON.stringify(info),
      row.answered,
      row.remind_ms,
      s.opt?.retryAt ?? s.op?.retryAt ?? null,
      id,
      lease,
    ).run();
    if (!save.meta.changes) throw new Failure(409, "stale");
    await bump(env).run();
  };
  try {
    const raw = typeof b.text === "string" ? u.clean(b.text) : "";
    const stopping = action === "send" && u.stop(raw);
    if (!retry && row.superseded && !stopping)
      throw new Failure(409, "superseded");
    const suppressed = await blocked();
    if (!row.payload && (row.owner || suppressed || action !== "open"))
      throw new Failure(409, "unavailable");
    store = new Workspace(await open(aes, id, row.payload));
    const d = store.data;
    const transport = pilotTransport(env, false, async (url) => {
      await persist();
      if (!url.endsWith("/opt-out") && (await blocked()))
        throw new Failure(409, "suppressed");
    });
    const engine = new Engine(store, {
      fetch: transport,
      adviser: adviser(env, store),
    });
    if (!row.payload) {
      const n = await open(aes, id + ":seed", row.seed);
      const { conversation_id: cid, messages } = await engine.start(
        n.awb,
        key,
        n,
      );
      const s = engine.require(cid);
      if (!messages.length) {
        await pq(
          env,
          "UPDATE pilot_inbox SET superseded=?,remind_ms=NULL WHERE id=?",
          now,
          id,
        ).run();
        await bump(env).run();
        throw new Failure(409, "unavailable");
      }
      s.started = row.opened;
      const history = pilotHistory(row, JSON.parse(row.summary));
      d.events[cid] = history.events;
      s.reminded = !!row.reminder;
      s.endedAt = row.ended;
      store.save(s, now, "shipment_checked");
      d.active = cid;
      d.sender = "sandbox";
      row.owner = scope;
      t = d.threads[cid] = {
        id: cid,
        label: pilotLabel(n),
        version: token(),
        lines: history.lines,
      };
      d.version = t.version;
      changed = true;
    } else {
      t = attachTimers(store, row);
      if (suppressed && !retry && !stopping) {
        return {
          phase: "suppressed",
          sandbox: true,
          lang: store.get(t.id).lang,
          version: d.version,
          lines: t.lines,
        };
      }
    }
    if (action === "send" || retry) {
      const before = engine.require(t.id);
      if (retry && !before.op && !before.opt) return;
      if (!retry && !stopping && d.version !== b.version)
        throw new Failure(409, "stale");
      if (
        !retry &&
        (before.phase === "suppressed" ||
          (before.phase === "closed" && !stopping))
      )
        return pilotSnapshot(store, row);
      if (
        !retry &&
        (!raw || raw.length > 1200 || (!stopping && t.lines.length >= 160))
      )
        throw new Failure(400, "invalid_text");
      if (stopping)
        await pq(
          env,
          "INSERT OR IGNORE INTO contact_optouts(contact_tag) VALUES (?)",
          row.contact,
        ).run();
      row.remind_ms = null;
      row.answered ??= now;
      t.version = d.version = token();
      changed = true;
      let replies = [];
      if (retry) {
        if (suppressed) store.block(before.contact);
        replies = await engine.tick();
      } else {
        t.lines.push({
          at: now,
          side: "customer",
          text: /(?:\d[\s()+-]*){10}|\botp\b|cvv|upi pin|card number|@\S+/i.test(
            raw,
          )
            ? "[Sensitive message hidden]"
            : raw,
          masked: before.intent === "address" || u.addressIntent(raw),
        });
        try {
          replies = (await engine.message(t.id, raw)).messages;
        } catch (e) {
          if (e.message !== "verification_pending") throw e;
          if (!stopping) replies = [{ text: pilotSay(before.lang, "pending") }];
        }
      }
      for (const m of replies)
        t.lines.push({
          side: "agent",
          text: m.text,
          at: Date.now(),
          masked: store.get(t.id).proposal?.action === "address",
        });
    }
    return pilotSnapshot(store, row);
  } finally {
    try {
      if (changed) await persist();
    } finally {
      await pq(
        env,
        "UPDATE pilot_inbox SET until_ms=0,lease=NULL WHERE id=? AND lease=?",
        id,
        lease,
      ).run();
    }
  }
}
async function pilotApi(env, scope, path, b, ctx) {
  const s = await syncState(env);
  const id = b.shipment || b.id;
  const now = Date.now();
  if (path === "/ops/list") {
    const revision = "pilot-" + (s?.revision || 0);
    if (s?.tenant && (!s.pulse || s.pulse < now - 60000) && s.until_ms <= now) {
      // A bounded catch-up for an offline runner. Only run existing scheduled work.
      if (
        s.next_ms <= now ||
        (await pq(
          env,
          "SELECT 1 AS due FROM pilot_inbox WHERE remind_ms<=? LIMIT 1",
          now,
        ).first())
      )
        ctx.waitUntil(pump(env).catch(() => {}));
    }
    const data = { revision, reasons, sync: pilotStatus(s) };
    if (revision !== b.revision) {
      const all = await pq(
        env,
        "SELECT " + pilotColumns + " FROM pilot_inbox",
      ).all();
      data.rows = all.results
        .map((r) => projectPilot(r, scope))
        .sort(
          (a, b) =>
            Number(a.locked) - Number(b.locked) ||
            b.latest - a.latest ||
            a.id.localeCompare(b.id),
        );
    }
    return data;
  }
  if (path === "/ops/create") {
    const key = await pilotKey(env, s);
    const claim = await pq(
      env,
      "UPDATE pilot_sync SET create_ms=? WHERE id=1 AND create_ms<=?",
      now,
      now - 30000,
    ).run();
    if (!claim.meta.changes) throw new Failure(429, "creation_limit");
    const n = await pilotTransport(env, false)(pilotOrigin + "/sandbox/ndr", {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        "Idempotency-Key": token(),
      },
      body: JSON.stringify({
        reason_code: "CUSTOMER_NOT_REACHABLE",
        language: "en",
        customer_name: "Demo",
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!n.ok) throw new Failure(503, "sandbox_unavailable");
    const event = await n.json();
    await insertPage(env, key, [event]);
    return await pq(
      env,
      "SELECT id FROM pilot_inbox WHERE event_key=?",
      await digest(JSON.stringify(["tenant", key]) + ":" + event.ndr_id),
    ).first();
  }
  if (!/^[A-Za-z0-9_-]{32}$/.test(id || ""))
    throw new Failure(404, "missing_case");
  if (path === "/ops/detail") return pilotDetail(env, scope, id);
  if (path === "/chat/status") {
    if (
      s?.tenant &&
      s.pulse < now - 60000 &&
      s.until_ms <= now &&
      (s.next_ms <= now ||
        (await pq(
          env,
          "SELECT 1 AS due FROM pilot_inbox WHERE id=? AND remind_ms<=?",
          id,
          now,
        ).first()))
    )
      ctx.waitUntil(pump(env).catch(() => {}));
    const row = await pq(
      env,
      "SELECT payload,reminder,ended,contact IN (SELECT contact_tag FROM contact_optouts) AS suppressed FROM pilot_inbox WHERE id=? AND owner=?",
      id,
      scope,
    ).first();
    if (!row?.payload) throw new Failure(404, "missing_case");
    const store = new Workspace(await open(await secret(env), id, row.payload));
    const result = pilotSnapshot(store, row);
    if (row.suppressed) {
      result.phase = "suppressed";
      delete result.shipment;
    }
    return result;
  }
  if (path === "/chat/open" || path === "/chat/send")
    return processPilot(
      env,
      scope,
      id,
      path.slice(6),
      b,
      await pilotKey(env, s),
    );
  throw new Failure(404, "unknown_path");
}
