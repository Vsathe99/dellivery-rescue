import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { fake, startTime } from "../tests/fake.ts";
import { istDate } from "../src/understand.ts";
const path = process.argv[2] ?? "../../work/pack/sample_conversations.jsonl";
const rows = readFileSync(path, "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
const byGroup: Record<string, number[]> = {},
  failed: string[] = [];
const score = (key: string, ok: boolean) => {
  const value = (byGroup[key] ??= [0, 0]);
  value[1]++;
  if (ok) value[0]++;
};
const replay: unknown[] = [];
for (const row of rows) {
  const { e, store, sh, effects, start, advance, requests } = fake(
    row.reason_code,
    row.language,
    row.city,
  );
  const id = await start();
  const turns = row.customer_turns;
  const replies: string[] = [];
  let early = false;
  for (const [i, text] of turns.entries()) {
    const reply = await e.message(id, text);
    replies.push(reply.messages[0]?.text ?? "");
    if (i < turns.length - 1 && effects.length) early = true;
  }
  if (!turns.length) {
    advance(31);
    await e.tick();
    advance(60);
    await e.tick();
  }
  const g = row.gold,
    s = e.require(id),
    events = store.history(id);
  const asked = (k: string) =>
    events.some((x) => x.event === "asked" && x.tag === k);
  const one = (name: string) => effects.length === 1 && effects[0] === name;
  const pins = requests
    .filter((q) => q.path.startsWith("/pincodes/"))
    .map((q) => q.path.split("/").at(-1));
  let ok = false;
  switch (g.action) {
    case "reattempt":
      ok =
        one("reattempt") &&
        sh.next_attempt?.date === istDate(startTime, g.day_offset) &&
        sh.next_attempt?.slot === g.slot;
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
      ok = events.some((x) => x.event === "close_politely") && !effects.length;
      break;
  }
  if (["reattempt", "prepaid", "rto", "address_update"].includes(g.action))
    ok =
      ok &&
      events.some((x) => x.event === "consent_recorded") &&
      events.some((x) => x.event === "verified");
  ok = ok && !early && s.lang === row.language && replies.every(Boolean);
  if (!ok)
    failed.push(
      row.conversation_id +
        " " +
        g.action +
        " " +
        s.lang +
        " " +
        s.phase +
        " " +
        events
          .slice(-2)
          .map((x) => x.event + "." + x.tag)
          .join(","),
    );
  score(g.action, ok);
  score(row.language, ok);
  replay.push({
    brand: row.brand,
    lang: s.lang,
    issue: s.reason,
    reason: s.why,
    causes: s.causes,
    outcome: s.result ?? null,
    replied: !!turns.length,
  });
  store.close();
}
console.table(
  Object.entries(byGroup).map(([category, [passed, total]]) => ({
    category,
    passed,
    total,
  })),
);
console.log(
  rows.length - failed.length + "/" + rows.length + " scripted cases passed",
);
if (!failed.length && process.argv.includes("--snapshot"))
  writeFileSync("web/pilot.json", JSON.stringify(replay));
if (failed.length) {
  console.log(failed.slice(0, 40).join("\n"));
  process.exitCode = 1;
}

