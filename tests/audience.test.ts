import { expect, test, vi } from "vitest";
import { once } from "node:events";
import { WebSocket } from "ws";
import { createApp } from "../server/app";
import { commentarySchedule } from "../server/audience";
import { describe } from "../server/ai";
import { initial, deliver, type Ball } from "../shared/cricket";

const calls = vi.hoisted(() => [] as number[]);
vi.mock("../server/ai", async (importOriginal) => {
  const original = await importOriginal<typeof import("../server/ai")>();
  return {
    ...original,
    ai: async (...args: Parameters<typeof original.ai>) => ({
      ...(await original.ai(...args)),
      commentary: async (b: Ball) => {
        calls.push(b.seq);
        return "Line " + b.seq;
      },
    }),
  };
});

test("idle simulation, coalesced catch-up, live fan-out, hidden tabs and reconnect", async () => {
  const app = await createApp(true);
  const clients: WebSocket[] = [];
  try {
    app.server.listen(0, "127.0.0.1");
    await once(app.server, "listening");
    const addr = app.server.address();
    if (!addr || typeof addr === "string") throw Error();
    const host = "127.0.0.1:" + addr.port;
    for (let i = 0; i < 6; i++) await app.tick("1");
    expect(calls).toEqual([]);
    const seen: number[] = [];
    async function join() {
      const ws = new WebSocket(
        "ws://" + host + "/ws?matchId=demo&since=6&hidden=1",
      );
      clients.push(ws);
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "commentary") seen.push(msg.seq);
      });
      await once(ws, "open");
      return ws;
    }
    const a = await join(),
      b = await join();
    async function signal(ws: WebSocket, value: string) {
      ws.send(value);
      ws.ping();
      await once(ws, "pong");
    }
    await app.tick("2");
    expect(calls).toEqual([]);
    await Promise.all([signal(a, "visible"), signal(b, "visible")]);
    await vi.waitFor(() => expect(seen.length).toBe(6), { timeout: 3000 });
    expect(calls).toEqual([7, 6, 5]);
    await signal(a, "hidden");
    await app.tick("6");
    expect(calls).toEqual([7, 6, 5, 8]);
    await signal(b, "hidden");
    await app.tick("0");
    expect(calls).toEqual([7, 6, 5, 8]);
    await signal(a, "visible");
    await vi.waitFor(() => expect(calls).toEqual([7, 6, 5, 8, 9]), {
      timeout: 3000,
    });
    a.close();
    await once(a, "close");
    await app.tick("4");
    expect(calls).toHaveLength(5);
    const res = await fetch(
      "http://" + host + "/api/matches/demo/balls?since=8",
    );
    const body = (await res.json()) as { balls: Ball[] };
    expect(body.balls[0].commentary).toBe("Line 9");
    expect(body.balls[1].commentary).toBe(describe(body.balls[1]));
  } finally {
    for (const ws of clients) ws.terminate();
    await app.close();
  }
}, 30000);

test("a slow catch-up never blocks new balls and stops when the last fan leaves", async () => {
  vi.useFakeTimers();
  try {
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const rows = [1, 2, 3].map((seq) => {
      const b = deliver(initial(), "4").event;
      b.seq = seq;
      b.commentary = describe(b);
      return b;
    });
    const started: number[] = [];
    const tasks: Promise<void>[] = [];
    const scheduler = commentarySchedule(
      rows,
      async (b) => {
        started.push(b.seq);
        if (b.seq === 3) await wait;
      },
      (work) => tasks.push(work),
    );
    scheduler.setActive(true);
    await vi.advanceTimersByTimeAsync(500);
    scheduler.live({ ...rows[0], seq: 4 });
    expect(started).toEqual([3, 4]);
    scheduler.setActive(false);
    release();
    await Promise.all(tasks);
    expect(started).toEqual([3, 4]);
  } finally {
    vi.useRealTimers();
  }
});
