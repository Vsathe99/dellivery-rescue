import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../src/engine.ts";
import { fake } from "./fake.ts";

async function fixture() {
  const f = fake(),
    id = await f.start();
  const send = (text: string) => f.e.message(id, text);
  const posts = () => f.requests.filter((q) => q.body);
  await send("tomorrow evening");
  assert.equal(f.e.require(id).phase, "confirm");
  return { ...f, id, send, posts };
}

test("422 retires payload and consent until a new offer is accepted", async (t) => {
  const f = await fixture();
  t.after(() => f.store.close());
  f.faults.deny = true;
  assert.match((await f.send("yes")).messages[0].text, /rejected/);
  assert(!f.e.require(f.id).op);
  f.faults.deny = false;
  await f.send("No, don't schedule that");
  await f.send("yes");
  f.advance(61);
  await f.e.tick();
  assert.equal(f.posts().length, 1);
  assert.deepEqual(f.effects, []);
  await f.send("day after tomorrow afternoon");
  assert.equal(f.posts().length, 1);
  await f.send("yes");
  assert.equal(f.posts().length, 2);
  assert.notEqual(f.posts()[0].id, f.posts()[1].id);
  assert.equal(f.sh.next_attempt?.slot, "afternoon");
});
test("409 with unchanged readback is terminal", async (t) => {
  const f = await fixture();
  t.after(() => f.store.close());
  let posts = 0;
  const transport = f.options.fetch;
  f.e.options.fetch = async (url, opts) => {
    if (opts.method === "POST") {
      posts++;
      return new Response(null, { status: 409 });
    }
    return transport(url, opts);
  };
  await f.send("yes");
  await f.send("yes");
  assert.equal(posts, 1);
  assert(!f.e.require(f.id).op);
  assert.equal(f.e.require(f.id).phase, "collect");
});
for (const fault of ["drop", "pre500", "rate"] as const)
  test("recover " + fault + " with one effect", async (t) => {
    const f = await fixture();
    t.after(() => f.store.close());
    f.faults[fault] = 1;
    await f.send("yes");
    await f.send("yes");
    assert.deepEqual(f.effects, ["reattempt"]);
    assert.equal(f.posts().length, fault === "pre500" ? 2 : 1);
    assert.equal(new Set(f.posts().map((x) => x.id)).size, 1);
    assert.deepEqual(f.posts()[0].body, f.posts().at(-1)?.body);
    if (fault === "rate") assert(f.clock.now() - f.requests[0].time >= 2000);
  });
for (const applied of [false, true])
  test(
    "withdraw during an unknown write, restart and read back only, applied=" +
      applied,
    async (t) => {
      const f = await fixture();
      t.after(() => f.store.close());
      const transport = f.options.fetch;
      let posts = 0,
        offline = false;
      f.e.options.fetch = async (url, opts) => {
        if (offline) throw Error("offline");
        if (opts.method === "POST") {
          posts++;
          if (applied) await transport(url, opts);
          offline = true;
          throw Error("response lost");
        }
        return transport(url, opts);
      };
      await assert.rejects(f.send("yes"), /verification_pending/);
      assert(f.e.require(f.id).op?.sent);
      await assert.rejects(f.send("no, don't book it"), /verification_pending/);
      assert(f.e.require(f.id).op?.reconcileOnly);
      const restarted = new Engine(f.store, f.e.options);
      offline = false;
      f.advance(2);
      await restarted.tick();
      const s = restarted.require(f.id);
      assert.equal(posts, 1);
      assert(!s.op);
      assert.equal(s.result, applied ? "reattempt" : undefined);
      assert.equal(f.effects.length, applied ? 1 : 0);
      assert.equal(
        f.store.history(f.id).filter((e) => e.event === "verified").length,
        applied ? 1 : 0,
      );
    },
  );
test("opt-out survives failed sync, retries with same id, remains silent", async (t) => {
  const f = await fixture();
  t.after(() => f.store.close());
  f.faults.pre500 = 4;
  await assert.rejects(f.send("STOP"), /verification_pending/);
  assert(f.store.blocked(f.e.require(f.id).contact));
  assert.deepEqual((await f.send("yes")).messages, []);
  f.advance(2);
  await f.e.tick();
  assert.deepEqual(f.effects, ["opt-out"]);
  assert.equal(new Set(f.posts().map((x) => x.id)).size, 1);
  assert.deepEqual((await f.send("hi")).messages, []);
});
test("customer withdrawal before first dispatch cancels the job", async (t) => {
  const f = await fixture();
  t.after(() => f.store.close());
  f.faults.unavailable = true;
  await assert.rejects(f.send("yes"), /verification_pending/);
  f.faults.unavailable = false;
  await f.send("no");
  f.advance(2);
  await f.e.tick();
  assert.equal(f.posts().length, 0);
  assert(!f.e.require(f.id).op);
});
test("repeated, punctuated and multilingual STOP never submits the pending return", async (t) => {
  for (const text of [
    "No thanks, STOP",
    "मैसेज नहीं चाहिए",
    "ab msg mat karo",
    "இனி மெசேஜ் வேண்டாம்",
  ]) {
    const f = await fixture();
    t.after(() => f.store.close());
    await f.send("send it back");
    assert.equal(f.e.require(f.id).proposal?.action, "rto");
    await f.send(text);
    assert.deepEqual((await f.send(text)).messages, []);
    assert.deepEqual((await f.send("yes")).messages, []);
    assert.deepEqual(f.effects, ["opt-out"]);
  }
});
