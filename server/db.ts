import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { initial } from "../shared/cricket";
export type Query = (sql: string, params?: any[]) => Promise<any[]>;
export async function database(memory = false) {
  const url = memory ? undefined : process.env.DATABASE_URL;
  if (!memory && process.env.NODE_ENV === "production" && !url)
    throw Error("Set DATABASE_URL for persistent hosting");
  const pool = url
    ? new Pool({
        connectionString: url,
        max: 5,
        connectionTimeoutMillis: 10000,
        query_timeout: 15000,
        onConnect: async (client) => {
          await client.query("SET search_path TO krikbuzz");
        },
      })
    : null;
  pool?.on("error", () => console.warn("Idle PostgreSQL connection closed"));
  const local = pool ? null : new PGlite(memory ? "memory://" : ".data");
  const query: Query = async (sql, params = []) =>
    pool
      ? (await pool.query(sql, params)).rows
      : (await local!.query(sql, params)).rows;
  const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
  if (pool) {
    // Retry only this idempotent startup step, never a fan's write.
    for (let attempt = 0; ; attempt++) {
      try {
        await pool.query("CREATE SCHEMA IF NOT EXISTS krikbuzz");
        break;
      } catch (error) {
        const failure = error as NodeJS.ErrnoException;
        const transient =
          ["ETIMEDOUT", "ECONNRESET", "EAI_AGAIN", "57P03"].includes(
            failure.code || "",
          ) || /connection timeout/i.test(failure.message);
        if (!transient || attempt >= 2) throw error;
        console.warn("Database connection delayed. Retrying startup.");
        await new Promise((resolve) =>
          setTimeout(resolve, 1000 * (attempt + 1)),
        );
      }
    }
    const active = await query("SELECT current_schema() AS name");
    if (active[0].name !== "krikbuzz")
      throw Error(
        "Use direct PostgreSQL or a session pooler supporting search_path=krikbuzz",
      );
    await pool.query(schema);
  } else await local!.exec(schema);
  await query("INSERT INTO matches VALUES('demo',$1) ON CONFLICT DO NOTHING", [
    JSON.stringify(initial()),
  ]);
  async function transaction<T>(fn: (q: Query) => Promise<T>) {
    if (local)
      return local.transaction((tx) =>
        fn(async (sql, p) => (await tx.query(sql, p)).rows),
      );
    const c = await pool!.connect();
    try {
      await c.query("BEGIN");
      const result = await fn(async (sql, p) => (await c.query(sql, p)).rows);
      await c.query("COMMIT");
      return result;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  return {
    query,
    transaction,
    close: () => (pool ? pool.end() : local!.close()),
  };
}
