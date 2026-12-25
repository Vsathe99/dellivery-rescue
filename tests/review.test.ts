import { test } from "node:test";
import assert from "node:assert/strict";
import { fake, startTime } from "./fake.ts";
import { cases } from "./review-cases.ts";
import { istDate, yes } from "../src/understand.ts";
for (const [name, turns, target] of cases) {
  test("review - " + name, async (ctx) => {
    const f = fake();
    ctx.after(() => f.store.close());
    const id = await f.start();
    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i],
        prior = f.e.require(id).proposal,
        count = f.effects.length;
      const r = await f.e.message(id, turn);
      const s = f.e.require(id);
      if (i > 0 && f.effects[count - 1] === "opt-out")
        assert.equal(r.messages.length, 0);
      for (const action of f.effects.slice(count)) {
        if (action !== "opt-out") {
          assert(yes(turn));
          assert.equal(prior?.action, action);
        }
      }
      if (target === "none" && !(i === 0 && name === "withdraw"))
        assert(!s.proposal, "unexpected proposal " + s.proposal?.action);
      if (target === "opt-out" && i === turns.length - 2)
        assert.equal(s.phase, "suppressed");
    }
    assert.equal(f.effects.join(",") || "none", target);
    if (target.includes("reattempt")) {
      assert.equal(f.sh.next_attempt?.date, istDate(startTime, 1));
      assert.equal(
        f.sh.next_attempt?.slot,
        name === "new-time" ? "afternoon" : "evening",
      );
    }
  });
}
