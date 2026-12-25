import { DatabaseSync } from "node:sqlite";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import type { Conversation } from "./types.ts";

// No customer text or credentials in SQL indexes or event metadata.
export class Store {
  db: DatabaseSync;
  #secret: Buffer;
  constructor(path = ":memory:", secret = randomBytes(32)) {
    this.#secret = secret;
    this.db = new DatabaseSync(path);
    this.db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;" +
        "CREATE TABLE IF NOT EXISTS current_cases(ref TEXT PRIMARY KEY,id TEXT);" +
        "CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,ref TEXT UNIQUE, contact TEXT, due INTEGER, data TEXT);" +
        "CREATE INDEX IF NOT EXISTS due_idx ON sessions(due);" +
        "CREATE TABLE IF NOT EXISTS blocked(contact TEXT PRIMARY KEY);" +
        "CREATE TABLE IF NOT EXISTS stops(id TEXT PRIMARY KEY, opid TEXT, at INTEGER);" +
        "CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,id TEXT,at INTEGER,event TEXT,tag TEXT);" +
        "CREATE INDEX IF NOT EXISTS history ON events(id,seq);" +
        "CREATE TABLE IF NOT EXISTS traffic(tenant TEXT,at INTEGER);CREATE INDEX IF NOT EXISTS quota ON traffic(tenant,at);" +
        "CREATE TABLE IF NOT EXISTS pauses(tenant TEXT PRIMARY KEY,until_ms INTEGER);" +
        "CREATE TABLE IF NOT EXISTS feed(ref TEXT PRIMARY KEY,tenant TEXT,data TEXT);",
    );
  }
  hash(...parts: string[]) {
    return createHmac("sha256", this.#secret)
      .update(JSON.stringify(parts))
      .digest("hex");
  }
  seal(data: unknown, id: string) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", this.#secret, iv);
    c.setAAD(Buffer.from(id));
    const body = Buffer.concat([c.update(JSON.stringify(data)), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
  }
  open<T = Conversation>(data: string, id: string): T {
    const buf = Buffer.from(data, "base64"),
      d = createDecipheriv("aes-256-gcm", this.#secret, buf.subarray(0, 12));
    d.setAAD(Buffer.from(id));
    d.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString(),
    );
  }
  tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  get(id: string) {
    const row = this.db.prepare("SELECT data FROM sessions WHERE id=?").get(id);
    return row ? this.open(String(row.data), id) : undefined;
  }
  current(tenant: string, awb: string) {
    const row = this.db
      .prepare("SELECT id FROM current_cases WHERE ref=?")
      .get(this.hash(tenant, awb));
    return row && this.get(String(row.id));
  }
  find(ref: string) {
    return this.db.prepare("SELECT id FROM sessions WHERE ref=?").get(ref)
      ?.id as string | undefined;
  }
  blocked(contact: string) {
    return !!this.db
      .prepare("SELECT 1 FROM blocked WHERE contact=?")
      .get(contact);
  }
  stop(id: string) {
    return this.db.prepare("SELECT opid,at FROM stops WHERE id=?").get(id);
  }
  block(contact: string) {
    this.db.prepare("INSERT OR IGNORE INTO blocked VALUES(?)").run(contact);
  }
  log(id: string, at: number, event: string, tag = "") {
    this.db
      .prepare("INSERT INTO events(id,at,event,tag) VALUES(?,?,?,?)")
      .run(id, at, event, tag);
  }
  history(id: string) {
    return this.db
      .prepare("SELECT seq,at,event,tag FROM events WHERE id=? ORDER BY seq")
      .all(id);
  }
  save(s: Conversation, at: number, event: string, tag = "") {
    const times = [
      s.opt?.retryAt,
      s.op?.retryAt,
      s.phase === "waiting"
        ? s.started + (s.reminded ? 90 : 30) * 60000
        : undefined,
    ].filter((x): x is number => x !== undefined);
    this.tx(() => {
      if (event === "opened" || event === "start_blocked") {
        this.db
          .prepare("INSERT OR REPLACE INTO current_cases VALUES(?,?)")
          .run(this.hash(s.tenant, s.awb), s.id);
      }
      this.db
        .prepare(
          "INSERT INTO sessions VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,due=excluded.due",
        )
        .run(
          s.id,
          this.hash(s.tenant, s.awb, s.ndr),
          s.contact,
          times.length ? Math.min(...times) : null,
          this.seal(s, s.id),
        );
      this.log(s.id, at, event, tag);
    });
  }
  due(now: number) {
    return this.db
      .prepare(
        "SELECT id FROM stops UNION SELECT id FROM sessions WHERE due<=? LIMIT 100",
      )
      .all(now)
      .map((r) => String(r.id));
  }
  pause(t: string, until: number) {
    this.db
      .prepare(
        "INSERT INTO pauses VALUES(?,?) ON CONFLICT(tenant) DO UPDATE SET until_ms=max(until_ms,excluded.until_ms)",
      )
      .run(t, until);
  }
  // Shared by workers using the same local file. Reserve each HTTP attempt separately.
  reserve(t: string, now: number, limit: number) {
    return this.tx(() => {
      const pause = Number(
        this.db.prepare("SELECT until_ms FROM pauses WHERE tenant=?").get(t)
          ?.until_ms ?? 0,
      );
      if (pause > now) return pause - now;
      this.db
        .prepare("DELETE FROM traffic WHERE tenant=? AND at<=?")
        .run(t, now - 60000);
      const row = this.db
        .prepare(
          "SELECT count(*) AS n,min(at) AS first FROM traffic WHERE tenant=?",
        )
        .get(t)!;
      if (Number(row.n) >= limit) return Number(row.first) + 60001 - now;
      this.db.prepare("INSERT INTO traffic VALUES(?,?)").run(t, now);
      return 0;
    });
  }
  close() {
    this.db.close();
  }
}
