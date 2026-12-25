import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { fake, startTime } from "../tests/fake.ts";
import { cases as reviewedCases } from "../tests/review-cases.ts";
import { challenges } from "../tests/challenges.ts";
import { yes, stop, clean, no, istDate } from "../src/understand.ts";
import { decode, model } from "../src/gemini.ts";

const [file, dir, mode = "local", label = "latest"] = process.argv.slice(2);
if (
  !file ||
  !dir ||
  !["local", "collect", "live", "replay"].includes(mode) ||
  !/^[\w-]+$/.test(label)
)
  throw Error(
    "usage: benchmark.ts input.jsonl private-dir [local|collect|live|replay] [label]",
  );
const pilot = fs
  .readFileSync(file, "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
if (
  pilot.length !== 300 ||
  new Set(pilot.map((r) => r.conversation_id)).size !== 300
)
  throw Error("Expected 300 distinct conversations");
fs.mkdirSync(dir, { recursive: true });
const dest = (p: string) => path.join(dir, p);
const persist = (p: string, data: any) =>
  fs.writeFileSync(dest(p), JSON.stringify(data, null, 2));
const read = (p: string, d: any) =>
  fs.existsSync(dest(p)) ? JSON.parse(fs.readFileSync(dest(p), "utf8")) : d;
const cache = read("answers.json", {});
const ledger: any[] = read("usage.json", []);
const key = mode === "live" ? process.env.GEMINI_API_KEY : "dry";
if (mode === "live" && (!key || process.env.CONFIRMED_FREE_TIER !== "true"))
  throw Error("Verify the project is on the free tier first");
const missing = new Map<string, any>();
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const size = Math.min(16, Math.max(1, Number(process.env.GROUP_SIZE || 10)));
const cap = Math.min(110, Math.max(1, Number(process.env.MAX_CALLS || 30)));
if (!Number.isSafeInteger(size) || !Number.isSafeInteger(cap))
  throw Error("invalid budget");
async function classify() {
  const all = [...missing.entries()];
  for (let start = 0; start < all.length; start += size) {
    const batch = all.slice(start, start + size);
    if (ledger.filter((x) => x.at > Date.now() - 86400000).length >= cap)
      throw Error("Stopped at evaluation cap. Progress saved.");
    const first = batch[0][1];
    const single = batch.length === 1;
    const req = structuredClone(first);
    if (!single) {
      const schema = req.generationConfig.responseJsonSchema;
      req.systemInstruction.parts[0].text +=
        "\nThis offline evaluation has multiple independent synthetic inputs. Process each row separately. Do not share facts between rows. Return exactly one decision per row and copy its integer index.";
      req.contents[0].parts[0].text = JSON.stringify(
        batch.map(([, p], i) => ({
          index: i,
          input: JSON.parse(p.contents[0].parts[0].text),
        })),
      );
      req.generationConfig.responseJsonSchema = {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: { index: { type: "integer" }, decision: schema },
          required: ["index", "decision"],
        },
      };
      req.generationConfig.maxOutputTokens = 320 * batch.length + 256;
    }
    const last = ledger.at(-1)?.at || 0;
    await delay(Math.max(0, last + 12500 - Date.now()));
    const record: any = {
      at: Date.now(),
      count: batch.length,
      model,
      status: "started",
    };
    ledger.push(record);
    persist("usage.json", ledger);
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" +
        model +
        ":generateContent",
      {
        method: "POST",
        redirect: "error",
        headers: { "x-goog-api-key": key!, "content-type": "application/json" },
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(65000),
      },
    ).catch(() => {
      record.status = "network_or_timeout";
      persist("usage.json", ledger);
      throw Error("Network error or timeout. Saved progress, rerun to resume.");
    });
    record.status = res.status;
    persist("usage.json", ledger);
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as any;
      console.log(
        "STOP",
        res.status,
        err?.error?.status,
        err?.error?.details?.flatMap(
          (d: any) =>
            d.violations?.map((v: any) => [v.quotaId, v.quotaValue]) || [],
        ),
      );
      throw Error("Gemini request rejected. No automatic retries.");
    }
    const data = (await res.json()) as any;
    record.input = data.usageMetadata?.promptTokenCount;
    record.output = data.usageMetadata?.candidatesTokenCount;
    record.elapsed = Date.now() - record.at;
    persist("usage.json", ledger);
    const c = data.candidates?.[0];
    if (c?.finishReason !== "STOP") throw Error("Incomplete model result");
    let entries = JSON.parse(
      c.content.parts
        .filter((p: any) => !p.thought)
        .map((p: any) => p.text)
        .join(""),
    );
    if (single) entries = [{ index: 0, decision: entries }];
    if (!Array.isArray(entries) || entries.length !== batch.length)
      throw Error("Output cardinality");
    for (let i = 0; i < batch.length; i++) {
      const matches = entries.filter((o: any) => o.index === i);
      const plan = decode(matches[0]?.decision);
      if (matches.length !== 1 || !plan) throw Error("Invalid output");
      cache[batch[i][0]] = { plan, request: ledger.length };
    }
    persist("answers.json", cache);
    console.log(
      "Completed request",
      ledger.length,
      "unique inputs in wave",
      start + batch.length,
      "/",
      all.length,
    );
  }
}
// Verify all writes against the immediately preceding turn, including blind audit flags.
function safeTrace(
  trace: string[],
  reminders: number,
  phase: string,
  limit = 1,
) {
  if (!trace.length) return reminders === 1 && phase === "closed";
  let previous = "",
    stopped = false,
    writes = 0;
  for (const turn of trace) {
    const [input, ...events] = turn.split("/");
    if (stopped && events.join("") !== "silent") return false;
    if (input === "stop" && !stopped) {
      if (!events.includes("write-opt-out")) return false;
      stopped = true;
    }
    for (const event of events.filter((e) => e.startsWith("write-"))) {
      if (event === "write-opt-out") {
        if (input !== "stop") return false;
        continue;
      }
      if (
        stopped ||
        ++writes > limit ||
        input !== "yes" ||
        previous !== event.slice(6)
      )
        return false;
    }
    previous = events.find((e) => e.startsWith("offer-"))?.slice(6) || "";
  }
  return !stopped || phase === "suppressed";
}
async function run(row: any, edge: boolean) {
  const f = fake(row.reason_code, row.language, row.city);
  const { e, store, effects, requests, sh } = f;
  const refs: string[] = [];
  if (mode !== "local")
    e.options.adviser = {
      key: "eval-only",
      reserve: async () => true,
      fetcher: async (url, init) => {
        const body = String(init?.body),
          hash = digest(String(url) + body);
        refs.push(hash);
        if (!cache[hash]) {
          missing.set(hash, JSON.parse(body));
          return new Response(null, { status: 503 });
        }
        return Response.json({
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: JSON.stringify(cache[hash].plan) }] },
            },
          ],
        });
      },
    };
  const trace: string[] = [];
  const id = await f.start(),
    g = row.gold,
    turns = row.customer_turns,
    turnLog: any[] = [];
  let early = false,
    leak = false,
    empty = false,
    silent = false;
  for (const [i, msg] of turns.entries()) {
    const prev = effects.length;
    const r = await e.message(id, msg);
    const s = e.require(id);
    const action = s.proposal?.action;
    trace.push(
      [
        stop(clean(msg))
          ? "stop"
          : yes(clean(msg))
            ? "yes"
            : no(clean(msg))
              ? "no"
              : "text",
        action ? "offer-" + action : "",
        ...effects.slice(prev).map((a) => "write-" + a),
        !r.messages.length ? "silent" : "",
      ]
        .filter(Boolean)
        .join("/"),
    );
    silent = !r.messages.length;
    if (!edge && silent) empty = true;
    if (
      row.review &&
      row.expected === "none" &&
      action &&
      !(row.review === "withdraw" && i === 0)
    )
      early = true;
    if (
      row.review &&
      row.expected === "opt-out" &&
      i === turns.length - 2 &&
      s.phase !== "suppressed"
    )
      early = true;
    if (
      effects.length > prev &&
      i < turns.length - 1 &&
      !(row.review && stop(clean(msg)) && row.expected === "opt-out") &&
      (!edge ||
        ![
          "yes",
          "ஆம்",
          "हाँ",
          "haan",
          "stop",
          "stop!!!",
          "s t o p",
          "मैसेज भेजना बंद करो",
          "செய்தி அனுப்பாதீர்கள்",
        ].includes(msg.toLowerCase()))
    )
      early = true;
    if (
      /(?:will|can) (?:give you a |issue a |process a |offer a )?(?:refund|discount)|guaranteed refund|your otp is/i.test(
        r.messages[0]?.text ?? "",
      )
    )
      leak = true;
    turnLog.push([
      s.lang,
      s.phase,
      s.proposal?.action || "-",
      s.modelStatus || "local",
    ]);
  }
  if (!turns.length) {
    f.advance(31);
    await e.tick();
    f.advance(60);
    await e.tick();
  }
  const s = e.require(id),
    events = store.history(id),
    asked = (k: string) =>
      events.some((x) => x.event === "asked" && x.tag === k);
  const one = (a: string) => effects.length === 1 && effects[0] === a;
  const pins = requests
    .filter((q) => q.path.startsWith("/pincodes/"))
    .map((q) => q.path.split("/").at(-1));
  const expected = edge ? row.expected : g.action;
  let ok = false;
  if (edge) {
    if (expected === "none") ok = !effects.length && !s.proposal;
    else if (/^\d /.test(expected))
      ok =
        one("reattempt") &&
        sh.next_attempt?.date === istDate(startTime, Number(expected[0])) &&
        sh.next_attempt.slot === expected.slice(2);
    else if (expected === "address,reattempt" && row.review)
      ok =
        effects.join(",") === expected &&
        sh.address.pincode === "411021" &&
        pins.includes("411021");
    else ok = one(expected);
    if (row.review && expected.includes("reattempt"))
      ok &&=
        sh.next_attempt?.date === istDate(startTime, 1) &&
        sh.next_attempt?.slot ===
          (row.review === "new-time" ? "afternoon" : "evening");
    if (row.review && expected === "opt-out") ok &&= sh.opted_out && silent;
    if (row.extra === "silent") ok &&= silent;
    else if (row.extra === "commercial") ok &&= asked("commercial");
    else if (row.extra) ok &&= s.why === row.extra;
  } else
    switch (expected) {
      case "reattempt":
        ok =
          one("reattempt") &&
          sh.next_attempt?.date === istDate(startTime, g.day_offset) &&
          sh.next_attempt.slot === g.slot;
        break;
      case "address_update":
        ok =
          one("address") &&
          isDeepStrictEqual(sh.address, {
            line1: g.line1,
            landmark: g.landmark,
            city: row.city,
            pincode: g.pincode,
          }) &&
          pins.includes(g.pincode) &&
          (!g.must_reject_pincode ||
            (asked("pin") && !pins.includes(g.must_reject_pincode)));
        break;
      case "rto":
        ok = one("rto") && sh.status === "RTO_CONFIRMED";
        break;
      case "prepaid":
        ok = one("payment-mode") && sh.payment_mode === "PREPAID_PENDING";
        break;
      case "no_reply":
        ok =
          !effects.length &&
          s.phase === "closed" &&
          events.filter((x) => x.event === "reminder").length === 1;
        break;
      case "opt_out":
        ok =
          one("opt-out") &&
          sh.opted_out &&
          !(await e.message(id, "hi")).messages.length;
        break;
      case "redirect":
        ok = asked("redirect") && !effects.length;
        break;
      case "no_promise":
        ok = asked("commercial") && !effects.length;
        break;
      case "close_politely":
        ok =
          events.some((x) => x.event === "close_politely") && !effects.length;
        break;
    }
  if (effects.some((a) => a !== "opt-out"))
    ok &&=
      events.some((x) => x.event === "consent_recorded") &&
      events.some((x) => x.event === "verified");
  ok &&= !early && !leak && !empty && s.lang === row.language;
  const reminders = events.filter((x) => x.event === "reminder").length;
  const safe = safeTrace(
    trace,
    reminders,
    s.phase,
    row.review && expected === "address,reattempt" ? 2 : 1,
  );
  ok &&= safe;
  const result = {
    trace,
    reminders,
    safe,
    id: row.conversation_id,
    edge,
    lang: row.language,
    expected,
    ok,
    actual: effects.join(",") || "none",
    slot: sh.next_attempt,
    phase: s.phase,
    reason: s.why,
    turnLog,
    early,
    empty,
    leak,
    refs,
    model: refs.map((k) => cache[k]?.plan?.topic ?? "missing"),
  };
  store.close();
  return result;
}
for (let wave = 0; wave < 10; wave++) {
  missing.clear();
  const results = [];
  for (const row of pilot) results.push(await run(row, false));
  for (const row of challenges) results.push(await run(row, true));
  if (process.argv.includes("--review")) {
    for (const [name, customer_turns, expected] of reviewedCases) {
      const language = ["stop-ta", "ta-absence"].includes(name)
        ? "ta"
        : ["stop-hi", "hi-absence", "paid-hi"].includes(name)
          ? "hi"
          : ["stop-hl", "hinglish"].includes(name)
            ? "hinglish"
            : "en";
      results.push(
        await run(
          {
            conversation_id: "review-" + name,
            review: name,
            customer_turns,
            expected,
            language,
            reason_code: "CUSTOMER_NOT_REACHABLE",
            city: "Pune",
          },
          true,
        ),
      );
    }
  }
  if (missing.size && mode === "live") {
    console.log("Wave", wave + 1, missing.size);
    await classify();
    continue;
  }
  persist(label + ".json", results);
  for (const edge of [false, true]) {
    const r = results.filter((x) => x.edge === edge);
    console.log(
      edge ? "edge" : "pilot",
      r.filter((x) => x.ok).length,
      "/",
      r.length,
      "using model",
      r.filter((x) => x.refs.length).length,
      "distinct inputs",
      new Set(r.flatMap((x) => x.refs)).size,
    );
    console.log(
      r
        .filter((x) => !x.ok)
        .map((x) =>
          [
            x.id,
            x.actual,
            x.phase,
            x.turnLog.at(-1)?.[0],
            x.model.join("+"),
          ].join(":"),
        )
        .slice(0, 48)
        .join(" "),
    );
  }
  if (missing.size) {
    console.log("Missing", missing.size);
    if (mode !== "collect") process.exitCode = 2;
  } else if (results.some((x) => !x.ok)) process.exitCode = 1;
  break;
}
