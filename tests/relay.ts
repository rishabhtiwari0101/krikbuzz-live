import assert from "node:assert/strict";
import { once } from "node:events";
import WebSocket from "ws";
import { createApp } from "../server/app";
import { replica, publisher } from "../server/relay";
import type { Server } from "node:http";
const url = process.env.TEST_REDIS_URL;
if (!url) throw Error("Use a dedicated TEST_REDIS_URL");
async function start(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error();
  return "http://127.0.0.1:" + addr.port;
}
let remoteActive = false;
const monitor = await publisher(url, (value) => {
  remoteActive = value;
});
async function waitForAudience(value: boolean) {
  for (let n = 0; n < 100 && remoteActive !== value; n++)
    await new Promise((r) => setTimeout(r, 20));
  assert.equal(remoteActive, value);
}
const primary = await createApp(true);
const origin = await start(primary.server);
const second = await replica(url, origin);
const relayOrigin = await start(second.server);
const socks: WebSocket[] = [];
async function listen(host: string, n: number) {
  const socket = new WebSocket(
    host.replace("http:", "ws:") + "/ws?matchId=demo&since=" + n,
  );
  socks.push(socket);
  const seen: number[] = [];
  socket.on("message", (message) => {
    const m = JSON.parse(message.toString());
    if (m.type === "ball") seen.push(m.seq);
  });
  await once(socket, "open");
  return seen;
}
try {
  const observer = new WebSocket(
    relayOrigin.replace("http:", "ws:") + "/ws?matchId=demo&since=0&hidden=1",
  );
  socks.push(observer);
  await once(observer, "open");
  assert.equal(remoteActive, false);
  observer.send("visible");
  await waitForAudience(true);
  observer.send("hidden");
  await waitForAudience(false);
  observer.send("visible");
  await waitForAudience(true);
  observer.close();
  await waitForAudience(false);
  const clients = await Promise.all(
    Array.from({ length: 50 }, (_, i) =>
      listen(i % 2 ? relayOrigin : origin, 0),
    ),
  );
  const [a, b] = clients;
  await primary.tick("4");
  await primary.tick("W");
  const c = await listen(relayOrigin, 1);
  await primary.tick("6");
  for (
    let i = 0;
    i < 80 && (c.length < 2 || clients.some((rows) => rows.length < 3));
    i++
  )
    await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(a, [1, 2, 3]);
  assert.deepEqual(b, a);
  for (const seen of clients) assert.deepEqual(seen, a);
  assert.deepEqual(c, [2, 3]);
  const question = await fetch(relayOrigin + "/api/matches/demo/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question: "What is the score?" }),
  });
  assert.match(((await question.json()) as { answer: string }).answer, /10\/1/);
  console.log(
    "50 clients, Redis fan-out, replay and Ask route passed on two HTTP servers",
  );
} finally {
  for (const s of socks) s.terminate();
  await second.close();
  monitor?.close();
  await primary.close();
}
