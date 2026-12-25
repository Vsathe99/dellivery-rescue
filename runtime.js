// Each encrypted record contains a single browser demo or one sandbox shipment.
const { Engine } = modules["./engine.ts"],
  { Failure } = modules["./types.ts"],
  u = modules["./understand.ts"],
  { Demo, cases } = modules["./demo.ts"],
  { token } = modules["./demo.ts"];
const enc = new TextEncoder(),
  dec = new TextDecoder();
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64 = (b) => {
  let out = "";
  for (let i = 0; i < b.length; i += 4096)
    out += String.fromCharCode(...b.subarray(i, i + 4096));
  return btoa(out);
};
const digest = async (v) =>
  b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(v))));
async function secret(env) {
  return crypto.subtle.importKey(
    "raw",
    bytes(env.RESCUE_SECRET),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
async function seal(k, scope, x) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = enc.encode(JSON.stringify(x));
  if (data.length > 1000000) throw new Failure(413, "demo_limit");
  return (
    b64(iv) +
    b64(
      new Uint8Array(
        await crypto.subtle.encrypt(
          { name: "AES-GCM", iv, additionalData: enc.encode(scope) },
          k,
          data,
        ),
      ),
    )
  );
}
async function open(k, scope, v) {
  if (!v)
    return {
      sessions: {},
      events: {},
      threads: {},
      sim: {},
      blocked: [],
      stops: {},
      archive: {},
    };
  return JSON.parse(
    dec.decode(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: bytes(v.slice(0, 16)),
          additionalData: enc.encode(scope),
        },
        k,
        bytes(v.slice(16)),
      ),
    ),
  );
}
class Workspace {
  constructor(data) {
    this.data = data;
    this.db = { exec() {}, prepare: (q) => this.local(q) };
  }
  // The in-memory working set is private to a single leased record.
  local(q) {
    const d = this.data;
    const row = (value) =>
      value && { id: value.id, data: JSON.stringify(value) };
    if (q.startsWith("INSERT OR IGNORE INTO stops"))
      return { run: (id, opid, at) => (d.stops[id] = { opid, at }) };
    if (q.startsWith("DELETE FROM stops"))
      return { run: (id) => delete d.stops[id] };
    if (q.startsWith("INSERT INTO simulated"))
      return { run: (id, v) => (d.sim[id] = v) };
    if (q.startsWith("SELECT data FROM simulated"))
      return { get: (id) => (d.sim[id] ? { data: d.sim[id] } : undefined) };
    if (q.startsWith("UPDATE simulated"))
      return { run: (v, id) => (d.sim[id] = v) };
    throw new Failure(500, "adapter_error");
  }
  seal(v) {
    return JSON.stringify(v);
  }
  open(v) {
    return JSON.parse(v);
  }
  tx(fn) {
    return fn();
  }
  hash(...v) {
    return JSON.stringify(v);
  }
  reserve() {
    return 0;
  }
  pause() {}
  stop(id) {
    return this.data.stops[id];
  }
  block(c) {
    if (!this.blocked(c)) this.data.blocked.push(c);
  }
  blocked(c) {
    return this.data.blocked.includes(c);
  }
  log(id, at, event, tag = "") {
    const a = (this.data.events[id] ??= []);
    a.push({ at, event, tag });
    if (a.length > 250) a.shift();
  }
  history(id) {
    return this.data.events[id] ?? [];
  }
  get(id) {
    return structuredClone(this.data.sessions[id]);
  }
  current(tenant, awb) {
    return structuredClone(
      Object.values(this.data.sessions).find(
        (s) => s.tenant === tenant && s.awb === awb,
      ),
    );
  }
  find(ref) {
    return Object.values(this.data.sessions).find(
      (s) => this.hash(s.tenant, s.awb, s.ndr) === ref,
    )?.id;
  }
  save(s, at, e, t) {
    this.data.sessions[s.id] = structuredClone(s);
    this.log(s.id, at, e, t);
  }
  due(now) {
    return Object.values(this.data.sessions)
      .filter(
        (s) =>
          s.op?.retryAt <= now ||
          s.opt?.retryAt <= now ||
          (s.phase === "waiting" &&
            s.started + (s.reminded ? 90 : 30) * 60000 <= now),
      )
      .map((s) => s.id);
  }
}
async function withScope(env, scope, create, readOnly, run) {
  const db = env.DB,
    key = await secret(env),
    now = Date.now(),
    lease = token();
  const q = (sql, ...bind) => db.prepare(sql).bind(...bind);
  if (readOnly) {
    const row = await q(
      "SELECT payload,revision FROM workspaces WHERE scope=? AND expires>?",
      scope,
      now,
    ).first();
    if (!row?.payload && !create) throw new Failure(404, "session_expired");
    if (row?.payload) {
      const state = new Workspace(await open(key, scope, row.payload));
      if (!state.due(now).length) return run(state, row.revision);
    }
  }
  if (create)
    await q(
      "INSERT INTO workspaces(scope,expires) VALUES (?,?) ON CONFLICT(scope) DO UPDATE SET expires=excluded.expires,handle=NULL,payload=NULL,until_ms=0 WHERE workspaces.expires<=?",
      scope,
      now + 86400000,
      now,
    ).run();
  let row;
  for (let i = 0; i < 12 && !row; i++) {
    const ts = Date.now();
    row = await q(
      "UPDATE workspaces SET lease=?,until_ms=? WHERE scope=? AND until_ms<=? AND expires>? RETURNING payload,revision,handle",
      lease,
      ts + 90000,
      scope,
      ts,
      ts,
    ).first();
    if (!row) await new Promise((r) => setTimeout(r, 120));
  }
  if (!row) throw new Failure(409, "busy_or_expired");
  const state = new Workspace(await open(key, scope, row.payload));
  const persist = async (finish = false) => {
    const v = await seal(key, scope, state.data);
    const r = await q(
      "UPDATE workspaces SET payload=?, handle=?, revision=revision+1, until_ms=?,expires=? WHERE scope=? AND lease=?",
      v,
      state.handle ?? row.handle,
      finish ? 0 : Date.now() + 90000,
      Date.now() + 86400000,
      scope,
      lease,
    ).run();
    if (!r.meta.changes) throw new Failure(409, "stale");
  };
  try {
    return await run(state, row.revision, persist);
  } finally {
    await persist(true);
  }
}
// Anonymous demo. Keep a shared sliding cap across Worker isolates, plus a per-workspace cap.
// A missed admission, database error, blocked output or unavailable quota uses the local engine.
function adviser(env, store) {
  if (!env.GEMINI_API_KEY?.trim()) return undefined;
  return {
    key: env.GEMINI_API_KEY.trim(),
    reserve: async () => {
      const at = Date.now();
      const calls = (store.data.modelCalls || []).filter(
        (t) => t > at - 86400000,
      );
      if (calls.length >= 20 || calls.filter((t) => t > at - 60000).length >= 6)
        return false;
      const result = await env.DB.prepare(
        "INSERT INTO attempts (tenant,at_ms) SELECT 'gemini',? WHERE (SELECT count(*) FROM attempts WHERE tenant='gemini' AND at_ms>?)<8 AND (SELECT count(*) FROM attempts WHERE tenant='gemini' AND at_ms>?)<150",
      )
        .bind(at, at - 60000, at - 86400000)
        .run();
      if (!result.meta.changes) return false;
      store.data.modelCalls = [...calls, at];
      return true;
    },
  };
}
// Persist a tenant-specific suppression tag across shipment workspaces.
// Only the opaque tag outlives a session. It cannot be used as a chat handle.
async function suppression(env) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(env.RESCUE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const tag = async (contact) =>
    b64(
      new Uint8Array(
        await crypto.subtle.sign(
          "HMAC",
          key,
          enc.encode("contact-optout-v1:" + contact),
        ),
      ),
    );
  return {
    tag,
    has: async (contact) =>
      !!(await env.DB.prepare(
        "SELECT 1 AS blocked FROM contact_optouts WHERE contact_tag=?",
      )
        .bind(await tag(contact))
        .first()),
    block: async (contact) =>
      env.DB.prepare(
        "INSERT OR IGNORE INTO contact_optouts(contact_tag) VALUES (?)",
      )
        .bind(await tag(contact))
        .run(),
  };
}
async function evaluate(env, path, b) {
  if (env.ENABLE_EVAL !== "true") throw new Failure(404, "disabled");
  const id = path.match(
    /^\/api\/eval\/conversations\/([a-f0-9-]{36})\/messages$/,
  )?.[1];
  if (!id && path !== "/api/eval/conversations")
    throw new Failure(404, "missing");
  if (
    !id &&
    (!/^[\x21-\x7e]{1,512}$/.test(b.tms_api_key || "") ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(b.awb || ""))
  )
    throw new Failure(400, "invalid_input");
  const tenant = id ? null : await digest("tenant:" + b.tms_api_key);
  const scope = id
    ? (
        await env.DB.prepare(
          "SELECT scope FROM workspaces WHERE handle=? AND expires>?",
        )
          .bind(id, Date.now())
          .first()
      )?.scope
    : await digest(tenant + ":" + b.awb);
  if (!scope) throw new Failure(404, "unknown_conversation");
  const registry = await suppression(env);
  const stopping =
    !!id &&
    typeof b.text === "string" &&
    b.text.length <= 2048 &&
    u.stop(u.clean(b.text));
  // Record the veto before waiting on a lease held by a concurrent message.
  if (stopping) {
    const row = await env.DB.prepare(
      "SELECT payload FROM workspaces WHERE scope=? AND handle=? AND expires>?",
    )
      .bind(scope, id, Date.now())
      .first();
    const known =
      row?.payload &&
      (await open(await secret(env), scope, row.payload)).sessions[id];
    if (!known) throw new Failure(404, "unknown_conversation");
    await registry.block(known.contact);
  }
  return withScope(env, scope, !id, false, async (store, rev, persist) => {
    const current = id ? store.get(id) : undefined;
    if (id && !current) throw new Failure(404, "unknown_conversation");
    if (
      current &&
      !stopping &&
      !current.opt &&
      (await registry.has(current.contact))
    )
      return { messages: [] };
    const perKey = tenant ?? store.data.tenant;
    store.data.tenant = perKey;
    let pausedUntil = 0;
    store.reserve = () => Math.max(0, pausedUntil - Date.now());
    store.pause = (_, until) => {
      pausedUntil = until;
    };
    const client = async (url, opts) => {
      for (;;) {
        const now = Date.now();
        const r = await env.DB.prepare(
          "INSERT INTO attempts (tenant,at_ms) SELECT ?,? WHERE (SELECT count(*) FROM attempts WHERE tenant=? AND at_ms>?)<28",
        )
          .bind(perKey, now, perKey, now - 60000)
          .run();
        if (r.meta.changes) break;
        const first = await env.DB.prepare(
          "SELECT min(at_ms) AS first FROM attempts WHERE tenant=? AND at_ms>?",
        )
          .bind(perKey, now - 60000)
          .first();
        await new Promise((r) =>
          setTimeout(r, Math.max(500, Number(first?.first) + 60100 - now)),
        );
      }
      if (opts.method === "POST") {
        await persist();
        if (
          current &&
          !url.endsWith("/opt-out") &&
          (await registry.has(current.contact))
        ) {
          store.block(current.contact);
          throw new Failure(409, "suppressed");
        }
      }
      return fetch(url, { ...opts, signal: AbortSignal.timeout(8000) });
    };
    const e = new Engine(store, {
      fetch: client,
      adviser: adviser(env, store),
    });
    if (id) {
      const result = await e.message(id, b.text);
      if (!stopping && (await registry.has(current.contact)))
        return { messages: [] };
      return result;
    }
    const response = await e.start(b.awb, b.tms_api_key);
    const s = store.get(response.conversation_id);
    if (s.phase === "suppressed") await registry.block(s.contact);
    if (await registry.has(s.contact)) response.messages = [];
    store.handle = response.conversation_id;
    return response;
  });
}
const secure = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
async function handle(req, env, ctx) {
  const url = new URL(req.url),
    path = url.pathname;
  if (path === "/api/pilot/tick" && req.method === "POST")
    return Response.json(await pilotTick(env, req), { headers: secure });
  if (path === "/health")
    return Response.json(
      {
        status: "ok",
        eval: env.ENABLE_EVAL === "true",
        geminiConfigured: !!env.GEMINI_API_KEY?.trim(),
        ready: !!env.DB && !!env.RESCUE_SECRET,
      },
      { headers: secure },
    );
  const asset =
    path === "/" && !url.searchParams.has("shipment")
      ? "start.html"
      : path === "/" || path === "/demo"
        ? "index.html"
        : path === "/ops" || path === "/ops/"
          ? "desk.html"
          : path.slice(1);
  if (req.method === "GET" && Object.hasOwn(assets, asset)) {
    const type = {
      html: "text/html",
      js: "text/javascript",
      css: "text/css",
      svg: "image/svg+xml",
      json: "application/json",
    }[asset.split(".").pop()];
    const headers = {
      ...secure,
      "Content-Type": type + "; charset=utf-8",
      "Content-Security-Policy":
        "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
    };
    if (
      type === "text/html" &&
      !req.headers.get("cookie")?.match(/(?:^|; )rescue=[\w-]{32}(?:;|$)/)
    )
      headers["Set-Cookie"] =
        "rescue=" +
        token() +
        "; HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=86400";
    return new Response(assets[asset], { headers });
  }
  if (req.method !== "POST") throw new Failure(404, "not_found");
  if (Number(req.headers.get("content-length")) > 16384)
    throw new Failure(413, "too_large");
  const raw = await req.text();
  if (raw.length > 16384) throw new Failure(413, "too_large");
  let b;
  try {
    b = JSON.parse(raw);
    if (!b || typeof b !== "object") throw Error();
  } catch {
    throw new Failure(400, "bad_json");
  }
  if (Math.random() < 0.04)
    ctx.waitUntil(
      env.DB.batch([
        env.DB.prepare("DELETE FROM workspaces WHERE expires<?").bind(
          Date.now(),
        ),
        env.DB.prepare(
          "DELETE FROM attempts WHERE (tenant!='gemini' AND at_ms<?) OR at_ms<?",
        ).bind(Date.now() - 60000, Date.now() - 86400000),
      ]),
    );
  if (path.startsWith("/api/eval/"))
    return Response.json(await evaluate(env, path, b), { headers: secure });
  const session = req.headers
    .get("cookie")
    ?.match(/(?:^|; )rescue=([\w-]{32})(?:;|$)/)?.[1];
  const ops = path.startsWith("/ops/");
  if (
    !session ||
    req.headers.get(ops ? "x-desk" : "x-chat") !== "1" ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    throw new Failure(403, "reload");
  const scope = await digest("support2:" + session);
  const data =
    b.source === "sandbox" || b.shipment
      ? await pilotApi(env, scope, path, b, ctx)
      : await support(env, scope, path, b);
  return Response.json(data, { headers: secure });
}
export default {
  async fetch(req, env, ctx) {
    try {
      return await handle(req, env, ctx);
    } catch (err) {
      return Response.json(
        {
          error:
            err instanceof Failure ? err.message : "temporarily_unavailable",
        },
        {
          status:
            err instanceof Failure && err.status >= 400 && err.status < 600
              ? err.status
              : 503,
          headers: secure,
        },
      );
    }
  },
};
