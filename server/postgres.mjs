import pg from "pg";
import { readdir, readFile } from "node:fs/promises";

// All SQL comes from the bundled application. Bind customer input separately.
function sqlForPostgres(sql) {
  let i = 0;
  let text = sql.replaceAll("?", () => "$" + ++i);
  if (text.startsWith("INSERT OR IGNORE INTO "))
    text =
      text.replace("INSERT OR IGNORE", "INSERT") + " ON CONFLICT DO NOTHING";
  return text.replace("max(pause_ms,", "greatest(pause_ms,");
}

export async function postgres(connectionString, schema = "public") {
  if (!/^[a-z][a-z0-9_]*$/.test(schema)) throw Error("Invalid schema");
  // Epoch milliseconds, count(*) and revisions use int8. The worker does numeric comparisons.
  const types = new pg.TypeOverrides();
  types.setTypeParser(20, (value) => {
    const n = Number(value);
    if (!Number.isSafeInteger(n)) throw Error("Integer outside safe range");
    return n;
  });
  const pool = new pg.Pool({
    connectionString,
    types,
    max: 6,
    connectionTimeoutMillis: 8000,
    statement_timeout: 12000,
    options: "-c search_path=" + schema,
  });
  pool.on("error", () => console.warn("Idle database connection lost"));
  async function transaction(fn) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const value = await fn(c);
      await c.query("COMMIT");
      return value;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
  try {
    await transaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(8517041)");
      await c.query(
        "CREATE TABLE IF NOT EXISTS rescue_migrations(name text PRIMARY KEY)",
      );
      const dir = new URL("../drizzle/", import.meta.url);
      for (const file of (await readdir(dir))
        .filter((f) => f.endsWith(".sql"))
        .sort()) {
        if (
          (
            await c.query("SELECT name FROM rescue_migrations WHERE name=$1", [
              file,
            ])
          ).rowCount
        )
          continue;
        const ddl = await readFile(new URL(file, dir), "utf8");
        await c.query(ddl.replace(/\bINTEGER\b/gi, "BIGINT"));
        await c.query("INSERT INTO rescue_migrations(name) VALUES ($1)", [
          file,
        ]);
      }
    });
  } catch (e) {
    await pool.end();
    throw e;
  }
  function prepare(sql) {
    const text = sqlForPostgres(sql);
    return {
      bind(...args) {
        const execute = (client) => client.query(text, args);
        const run = async (client = pool) => {
          // Serialize quota admissions across overlapping requests and deploys.
          if (client === pool && /^INSERT INTO attempts\b/.test(text))
            return transaction(async (c) => {
              await c.query("SELECT pg_advisory_xact_lock(8517042)");
              return run(c);
            });
          return { meta: { changes: (await execute(client)).rowCount } };
        };
        return {
          first: async () => (await execute(pool)).rows[0] ?? null,
          all: async () => ({ results: (await execute(pool)).rows }),
          run,
        };
      },
    };
  }
  return {
    prepare,
    batch: (commands) =>
      transaction(async (c) => {
        const results = [];
        for (const q of commands) results.push(await q.run(c));
        return results;
      }),
    close: () => pool.end(),
  };
}
