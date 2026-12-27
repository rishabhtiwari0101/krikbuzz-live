import WebSocket from "ws";
const base = process.argv[2] || "http://localhost:3000";
const url = base + "/api/matches/demo";
const snapshot = async () => (await (await fetch(url)).json()) as any;
let offset = 0,
  best = Infinity;
for (let i = 0; i < 5; i++) {
  const t = Date.now(),
    s = await snapshot(),
    rtt = Date.now() - t;
  if (rtt < best) {
    best = rtt;
    offset = s.updatedAt - t - rtt / 2;
  }
}
const start = (await snapshot()).state.seq;
const end = start + 32,
  latencies: number[] = [];
let replayed = 0;
const timeout = setTimeout(() => {
  console.error("Timed out");
  process.exit(1);
}, 120000);
await Promise.all(
  Array.from(
    { length: 50 },
    (_, i) =>
      new Promise<void>((resolve, reject) => {
        let last = start,
          disconnected = false;
        async function connect() {
          const high = disconnected ? (await snapshot()).state.seq : start;
          const ws = new WebSocket(
            base.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + last,
          );
          let intentional = false;
          ws.on("error", reject);
          ws.on("close", () => {
            if (!intentional && last < end)
              reject(Error("client dropped " + i));
          });
          ws.on("message", (data) => {
            const b = JSON.parse(data.toString());
            if (b.type !== "ball" || last >= end) return;
            if (b.seq !== last + 1)
              return reject(Error("sequence " + last + " -> " + b.seq));
            last = b.seq;
            if (last > high) latencies.push(Date.now() + offset - b.createdAt);
            else replayed++;
            if (last === end) {
              ws.close();
              resolve();
            }
            if (i < 10 && !disconnected && last === start + 8) {
              intentional = true;
              disconnected = true;
              ws.close();
              setTimeout(() => connect().catch(reject), 8100);
            }
          });
        }
        connect().catch(reject);
      }),
  ),
);
clearTimeout(timeout);
latencies.sort((a, b) => a - b);
const max = latencies.at(-1)!,
  p95 = latencies[Math.floor(0.95 * latencies.length)];
console.log({
  clients: 50,
  live: latencies.length,
  replayed,
  max,
  p95,
  clockUncertaintyMs: best / 2,
});
if (
  max >= 1000 ||
  p95 >= 500 ||
  replayed < 30 ||
  latencies.length + replayed !== 1600
)
  process.exitCode = 1;
