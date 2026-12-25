import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { postgres } from "../server/postgres.mjs";

const connectionString = process.env.TEST_DB_URL;
if (!connectionString || new URL(connectionString).hostname !== "db")
  throw Error("Use the local Docker Compose verify service.");
const admin = new pg.Client({ connectionString });
const schema = "verify_" + randomBytes(10).toString("hex");
await admin.connect();
await admin.query("CREATE SCHEMA " + schema);
let db;
try {
  process.env.ENABLE_EVAL = "true";
  const { env } = await import("../local.mjs");
  for (const test of [
    "worker-pilot",
    "worker-recovery",
    "worker-gemini",
    "volume",
  ]) {
    db = await postgres(connectionString, schema);
    env.DB = db;
    if (test === "worker-gemini") env.GEMINI_API_KEY = "fake-test-value";
    else delete env.GEMINI_API_KEY;
    const originalNow = Date.now;
    const originalFetch = globalThis.fetch;
    try {
      await import("./" + test + ".mjs");
    } finally {
      Date.now = originalNow;
      globalThis.fetch = originalFetch;
    }
    await db.close();
    db = null;
    await admin.query(
      "TRUNCATE " +
        [
          "pilot_sync",
          "pilot_inbox",
          "attempts",
          "workspaces",
          "contact_optouts",
        ]
          .map((t) => schema + "." + t)
          .join(","),
    );
  }
  db = await postgres(connectionString, schema);
  const admit = () =>
    db
      .prepare(
        "INSERT INTO attempts (tenant,at_ms) SELECT ?,? WHERE (SELECT count(*) FROM attempts WHERE tenant=? AND at_ms>?)<28",
      )
      .bind("test", Date.now(), "test", 0)
      .run();
  const results = await Promise.all(Array.from({ length: 40 }, admit));
  assert.equal(
    results.reduce((a, r) => a + r.meta.changes, 0),
    28,
  );
  await db.close();
  db = null;
  db = await postgres(connectionString, schema);
  assert.equal(
    (await db.prepare("SELECT count(*) AS n FROM attempts").bind().first()).n,
    28,
  );
  console.log(
    "PASS Postgres migrations, restart, concurrency and quota enforcement",
  );
} finally {
  await db?.close().catch(() => {});
  await admin.query("DROP SCHEMA " + schema + " CASCADE");
  await admin.end();
}
