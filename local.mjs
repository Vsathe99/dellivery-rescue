import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import worker from "./worker/index.js";
const db = new DatabaseSync(":memory:");
db.exec(
  fs.readFileSync(
    new URL("./drizzle/0000_workspace.sql", import.meta.url),
    "utf8",
  ),
);
db.exec(
  fs.readFileSync(
    new URL("./drizzle/0001_suppression.sql", import.meta.url),
    "utf8",
  ),
);
db.exec(
  fs.readFileSync(new URL("./drizzle/0002_inbox.sql", import.meta.url), "utf8"),
);
export const env = {
  PILOT_RUNNER_PUBLIC_KEY: process.env.PILOT_RUNNER_PUBLIC_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  ENABLE_EVAL: process.env.ENABLE_EVAL || "false",
  RESCUE_SECRET: randomBytes(32).toString("base64"),
  DB: {
    prepare(sql) {
      return {
        bind(...a) {
          const q = db.prepare(sql);
          return {
            first: async () => q.get(...a) ?? null,
            all: async () => ({ results: q.all(...a) }),
            run: async () => ({ meta: q.run(...a) }),
          };
        },
      };
    },
    batch: async (qs) => Promise.all(qs.map((v) => v.run())),
  },
};
export const request = (req) => worker.fetch(req, env, { waitUntil() {} });
if (import.meta.main) {
  const root = "http://127.0.0.1:8843";
  http
    .createServer(async (req, res) => {
      try {
        const parts = [];
        for await (const buf of req) parts.push(buf);
        const r = await request(
          new Request(root + req.url, {
            headers: req.headers,
            method: req.method,
            body: parts.length ? Buffer.concat(parts) : undefined,
          }),
        );
        const headers = Object.fromEntries(r.headers);
        if (headers["set-cookie"])
          headers["set-cookie"] = headers["set-cookie"].replace("; Secure", "");
        res.writeHead(r.status, headers);
        res.end(Buffer.from(await r.arrayBuffer()));
      } catch {
        res.writeHead(500);
        res.end();
      }
    })
    .listen(8843, "127.0.0.1", () => console.log(root));
}
