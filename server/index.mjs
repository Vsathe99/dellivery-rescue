import { createHash } from "node:crypto";
import { createServer } from "node:http";
import worker, { wakePilot } from "../worker/index.js";
import { postgres } from "./postgres.mjs";

const config = process.env;
const port = Number(config.PORT || 10000);
const secure = Boolean(config.RENDER) || config.COOKIE_SECURE !== "false";
const key = config.RESCUE_SECRET || "";
if (key.length < 32 || !config.DATABASE_URL) {
  console.error(
    "Set DATABASE_URL and a stable, random RESCUE_SECRET of at least 32 characters.",
  );
  process.exit(1);
}
const DB = await postgres(config.DATABASE_URL).catch(() => {
  console.error(
    "Database connection or migration failed. Check the internal Postgres URL.",
  );
  process.exit(1);
});
const env = {
  RESCUE_SECRET: createHash("sha256").update(key).digest("base64"),
  ENABLE_EVAL: config.ENABLE_EVAL || "false",
  GEMINI_API_KEY: config.GEMINI_API_KEY,
  DB,
};
const jobs = new Set();
const ctx = {
  waitUntil(job) {
    jobs.add(job);
    job
      .catch(() => console.warn("Deferred job failed"))
      .finally(() => jobs.delete(job));
  },
};
let closing = false,
  timer;
async function tick() {
  let delay = 30000;
  try {
    const state = await wakePilot(env);
    delay = Math.min(30000, Math.max(12500, state.next - Date.now() + 150));
    if (state.error) console.warn("Sandbox synchronization pending. Retrying.");
  } catch {
    console.warn("Clock unavailable. Retrying.");
  } finally {
    if (!closing) timer = setTimeout(() => ctx.waitUntil(tick()), delay);
  }
}
function fail(res, status) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(
    JSON.stringify({ error: status === 413 ? "too_large" : "unavailable" }),
  );
}
const server = createServer(
  { requestTimeout: 30000, headersTimeout: 12000 },
  async (req, res) => {
    try {
      if (closing) return fail(res, 503);
      if (
        req.method !== "GET" &&
        req.method !== "HEAD" &&
        req.method !== "POST"
      )
        return fail(res, 405);
      if (Number(req.headers["content-length"]) > 16384) return fail(res, 413);
      const parts = [];
      let length = 0;
      for await (const part of req) {
        length += part.length;
        if (length > 16384) return fail(res, 413);
        parts.push(part);
      }
      if (req.url === "/health")
        await DB.prepare("SELECT 1 FROM pilot_sync LIMIT 1").bind().first();
      const request = new Request("https://service.internal" + req.url, {
        method: req.method === "HEAD" ? "GET" : req.method,
        headers: req.headers,
        body: length ? Buffer.concat(parts) : undefined,
      });
      const response = await worker.fetch(request, env, ctx);
      const headers = Object.fromEntries(response.headers);
      if (!secure && headers["set-cookie"])
        headers["set-cookie"] = headers["set-cookie"].replace("; Secure", "");
      headers["X-Frame-Options"] = "DENY";
      res.writeHead(response.status, headers);
      res.end(
        req.method === "HEAD"
          ? undefined
          : Buffer.from(await response.arrayBuffer()),
      );
    } catch {
      if (!res.headersSent) fail(res, 503);
      else res.end();
    }
  },
);
server.listen(port, "0.0.0.0", () => {
  console.log("Dellivery support listening on port", port);
  if (config.PILOT_ENABLED !== "false") ctx.waitUntil(tick());
});
async function stop() {
  if (closing) return;
  closing = true;
  clearTimeout(timer);
  setTimeout(() => process.exit(1), 25000).unref();
  await new Promise((resolve) => server.close(resolve));
  await Promise.allSettled(jobs);
  await DB.close();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
