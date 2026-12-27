import { test, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DeliveryJournal } from "../server/journal";
import { deliver, initial } from "../shared/cricket";

test("records balls during a stalled database and retries in order after restart", async () => {
  const folder = mkdtempSync(join(tmpdir(), "krikbuzz-journal-"));
  const url = "postgres://localhost/krikbuzz_test";
  const first = deliver(initial(), "6");
  const second = deliver(first.next, "Wd");
  let release!: () => void;
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  const blocked = new DeliveryJournal(
    url,
    async () => {
      await delay;
      throw Error("Database down");
    },
    folder,
  );
  expect(() => new DeliveryJournal(url, async () => {}, folder)).toThrow(
    /Another simulator/,
  );
  blocked.append(first);
  blocked.append(second);
  expect(blocked.rows()).toEqual([first, second]);
  release();
  await blocked.close();
  const received: number[] = [];
  const resumed = new DeliveryJournal(
    url,
    async (r) => {
      received.push(r.event.seq);
    },
    folder,
  );
  expect(resumed.rows()[1].next.runs).toBe(7);
  resumed.start();
  await resumed.close();
  expect(received).toEqual([1, 2]);
  const empty = new DeliveryJournal(url, async () => {}, folder);
  expect(empty.rows()).toEqual([]);
  await empty.close();
  rmSync(folder, { recursive: true });
});
