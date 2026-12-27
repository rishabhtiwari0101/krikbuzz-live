import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { deliver } from "../shared/cricket";

type Delivery = ReturnType<typeof deliver>;

// A single writer per demo database. Acknowledged rows are removed only
// after the remote score, delivery and prediction settlement commit together.
export class DeliveryJournal {
  private db: DatabaseSync;
  private writer: DatabaseSync;
  private task?: Promise<void>;
  private closing = false;
  private retry?: NodeJS.Timeout;
  constructor(
    url: string,
    private persist: (r: Delivery) => Promise<void>,
    directory = ".pending",
  ) {
    const { host, username, pathname } = new URL(url);
    const key = createHash("sha256")
      .update([host, username, pathname].join("|"))
      .digest("hex");
    mkdirSync(directory, { recursive: true });
    // Hold a separate SQLite lock for the process lifetime. A crash frees it
    // automatically without leaving a stale PID or locking the delivery log.
    this.writer = new DatabaseSync(join(directory, key + ".writer"));
    try {
      this.writer.exec("BEGIN IMMEDIATE");
    } catch {
      this.writer.close();
      throw Error(
        "Another simulator already uses this delivery queue. Stop it first.",
      );
    }
    this.db = new DatabaseSync(join(directory, key + ".sqlite"));
    this.db.exec(
      "PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS pending(seq INTEGER PRIMARY KEY, payload TEXT NOT NULL)",
    );
  }
  rows(): Delivery[] {
    return this.db
      .prepare("SELECT payload FROM pending ORDER BY seq")
      .all()
      .map((row) => JSON.parse(String(row.payload)));
  }
  append(r: Delivery) {
    this.db
      .prepare("INSERT INTO pending VALUES (?,?)")
      .run(r.event.seq, JSON.stringify(r));
    this.start();
  }
  start() {
    if (this.task || this.closing || this.retry) return;
    this.task = this.drain()
      .catch(() => {
        console.warn("Delivery sync delayed. Retrying from disk.");
        if (!this.closing)
          this.retry = setTimeout(() => {
            this.retry = undefined;
            this.start();
          }, 2000);
      })
      .finally(() => {
        this.task = undefined;
      });
  }
  private async drain() {
    while (true) {
      const row = this.db
        .prepare("SELECT seq,payload FROM pending ORDER BY seq LIMIT 1")
        .get();
      if (!row) return;
      await this.persist(JSON.parse(String(row.payload)));
      this.db.prepare("DELETE FROM pending WHERE seq=?").run(row.seq);
    }
  }
  async close() {
    this.closing = true;
    clearTimeout(this.retry);
    await this.task;
    this.db.close();
    this.writer.close();
  }
}
