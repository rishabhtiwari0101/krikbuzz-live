import { audience } from "./audience";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { createClient } from "redis";
import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import express from "express";
// Only the Railway edge or a private trusted relay may set this header.
export function clientIp(req: express.Request, env: NodeJS.ProcessEnv) {
  const edge = req.get("x-real-ip");
  return env.RAILWAY_PUBLIC_DOMAIN && edge && isIP(edge)
    ? edge
    : req.ip || "unknown";
}
const channel = "krikbuzz:demo:v1";
function client(url: string) {
  const redis = createClient({ url, disableOfflineQueue: true });
  redis.on("error", () =>
    console.warn("Redis unavailable. Retrying connection."),
  );
  return redis;
}
const presence = channel + ":audience";
export async function publisher(
  url: string | undefined,
  changed: (active: boolean) => void,
) {
  if (!url) return null;
  const c = client(url);
  const observer = client(url);
  await Promise.all([c.connect(), observer.connect()]);
  const relays = new Map<string, number>();
  await observer.subscribe(presence, (msg) => {
    const id = msg.slice(1);
    if (msg.startsWith("+")) relays.set(id, Date.now() + 25000);
    else relays.delete(id);
    changed(relays.size > 0);
  });
  // Expire the presence of disconnected relay processes even after a crash.
  const expiry = setInterval(() => {
    for (const [id, until] of relays) if (until < Date.now()) relays.delete(id);
    changed(relays.size > 0);
  }, 5000);
  return {
    publish: (message: string) => {
      void c.publish(channel, message).catch(() => {});
    },
    close: () => {
      clearInterval(expiry);
      observer.destroy();
      c.destroy();
    },
  };
}

// Only the primary writes scores and moderates requests. The relay can run
// behind the same load balancer and does not need database or AI credentials.
export async function replica(url: string, primary: string) {
  const origin = new URL(primary).origin;
  const app = express(),
    server = createServer(app),
    hub = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });
  const sub = client(url);
  const clients = new Map<
    WebSocket,
    { buffer: string[] | null; last: number }
  >();
  function drop() {
    for (const ws of clients.keys()) ws.close(1012, "Reconnect to replay");
  }
  sub.on("reconnecting", drop);
  const sender = client(url);
  await Promise.all([sub.connect(), sender.connect()]);
  const id = randomUUID();
  let watching = false;
  function announce() {
    return sender
      .publish(presence, (watching ? "+" : "-") + id)
      .catch(() => {});
  }
  const { track, prune } = audience((active) => {
    watching = active;
    void announce();
  });
  const alive = new Set<WebSocket>();
  const heartbeat = setInterval(() => {
    prune();
    if (watching) void announce();
  }, 10000);
  const ping = setInterval(() => {
    for (const ws of clients.keys()) {
      if (!alive.delete(ws)) ws.terminate();
      else ws.ping();
    }
  }, 25000);
  function send(ws: WebSocket, msg: string) {
    const c = clients.get(ws);
    if (!c || ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 2097152) return ws.close(1013);
    const item = JSON.parse(msg);
    if (item.type === "ball") {
      if (item.seq <= c.last) return;
      if (item.seq !== c.last + 1) return ws.close(1012);
      c.last = item.seq;
    }
    ws.send(msg);
  }
  await sub.subscribe(channel, (msg) => {
    for (const [ws, c] of clients) {
      if (!c.buffer) send(ws, msg);
      else if (c.buffer.length < 500) c.buffer.push(msg);
      else ws.close(1013);
    }
  });
  hub.on("connection", async (ws, req) => {
    const params = new URL(req.url!, origin).searchParams,
      last = Number(params.get("since") || 0);
    if (
      !sub.isReady ||
      params.get("matchId") !== "demo" ||
      !Number.isSafeInteger(last) ||
      last < 0
    )
      return ws.close(1008);
    const c: { buffer: string[] | null; last: number } = { buffer: [], last };
    clients.set(ws, c);
    track(ws, params.get("hidden") === "1");
    ws.on("error", () => ws.terminate());
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("close", () => {
      clients.delete(ws);
      alive.delete(ws);
    });
    try {
      const res = await fetch(
        origin + "/api/matches/demo/balls?since=" + last,
        { signal: AbortSignal.timeout(20000) },
      );
      if (!res.ok) throw Error();
      const { balls } = (await res.json()) as any;
      for (const ball of balls) {
        if (ws.readyState !== WebSocket.OPEN) return;
        send(ws, JSON.stringify(ball));
        while (ws.readyState === WebSocket.OPEN && ws.bufferedAmount > 524288)
          await new Promise((r) => setTimeout(r, 10));
      }
      for (const msg of c.buffer!) send(ws, msg);
      c.buffer = null;
    } catch {
      ws.close(1011);
    }
  });
  app.use(express.static("dist"));
  app.use(
    "/api",
    express.raw({ type: "*/*", limit: "8kb" }),
    async (req, res) => {
      try {
        const target = new URL(origin + req.originalUrl);
        if (target.origin !== origin || !target.pathname.startsWith("/api/"))
          return res.sendStatus(400);
        const r = await fetch(target, {
          method: req.method,
          headers: {
            "x-real-ip": clientIp(req, process.env),
            origin: req.get("origin") || "",
            authorization: req.get("authorization") || "",
            "content-type": "application/json",
          },
          body: ["POST", "DELETE"].includes(req.method) ? req.body : undefined,
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        });
        res
          .status(r.status)
          .type("json")
          .set("Cache-Control", "no-store")
          .send(await r.text());
      } catch {
        res.sendStatus(503);
      }
    },
  );
  return {
    server,
    start: () => {},
    close: async () => {
      for (const ws of hub.clients) ws.terminate();
      hub.close();
      server.close();
      clearInterval(heartbeat);
      clearInterval(ping);
      watching = false;
      await announce();
      sender.destroy();
      sub.destroy();
    },
  };
}
