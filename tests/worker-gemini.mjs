// Exercise the real Worker boundary. Never read a live key or contact Google during this test.
import assert from "node:assert/strict";
process.env.GEMINI_API_KEY = "fake-test-value";
const { request } = await import("../local.mjs");
let count = 0;
globalThis.fetch = async (url, init) => {
  count++;
  assert.equal(new URL(url).hostname, "generativelanguage.googleapis.com");
  assert.equal(init.headers["x-goog-api-key"], "fake-test-value");
  assert(!init.body.includes("fake-test-value"));
  return Response.json({
    candidates: [
      {
        finishReason: "STOP",
        content: {
          parts: [
            {
              text: JSON.stringify({
                language: "en",
                tone: "plain",
                topic: "cost",
                reason: "unknown",
                slot: "unknown",
                question: "",
              }),
            },
          ],
        },
      },
    ],
  });
};
const root = "https://example.org";
const visitor = async () => {
  const cookie = (await request(new Request(root))).headers
    .get("set-cookie")
    .split(";")[0];
  let state;
  async function chat(path, text) {
    const r = await request(
      new Request(root + "/chat/" + path, {
        method: "POST",
        headers: { cookie, "X-Chat": "1" },
        body: JSON.stringify({ text, version: state?.version }),
      }),
    );
    assert(r.ok);
    state = await r.json();
    assert(!JSON.stringify(state).includes("fake-test-value"));
    return state;
  }
  await chat("open");
  return (t) => chat("send", t);
};
const a = await visitor();
const b = await visitor();
const first = await a("What is due on arrival?");
assert.equal(first.responseMode, "gemini");
assert.match(first.lines.at(-1).text, /1,499/);
assert.equal((await a("My address is wrong")).responseMode, "local");
assert.equal((await a("STOP")).phase, "suppressed");
assert.equal(count, 1);
for (let i = 0; i < 6; i++)
  assert.equal((await b("What is due on arrival?")).responseMode, "gemini");
assert.equal((await b("Where is my order?")).responseMode, "local");
const c = await visitor();
assert.equal((await c("What is due on arrival?")).responseMode, "gemini");
assert.equal((await c("Where is my order?")).responseMode, "local");
assert.equal(count, 8);
console.log(
  "PASS compiled Worker, model routing, privacy, session and global quota gates",
);
