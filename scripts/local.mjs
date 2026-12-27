// A local-only controller for a background demo. No HTTP shutdown endpoint.
import "dotenv/config";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";

const directory = ".pending";
const signal = directory + "/local-stop";
const port = Number(process.env.PORT || 3000);
const origin = "http://127.0.0.1:" + port;
async function listening() {
  try {
    await fetch(origin + "/api/health", { signal: AbortSignal.timeout(2000) });
    return true;
  } catch (err) {
    if (err.cause?.code === "ECONNREFUSED") return false;
    throw err;
  }
}
mkdirSync(directory, { recursive: true });
if (process.argv.includes("--handoff")) {
  if (await listening()) {
    writeFileSync(signal, "stop");
    for (let i = 0; i < 100 && existsSync(signal); i++) await delay(250);
    if (existsSync(signal))
      throw Error(
        "Shutdown not confirmed. Stop the server in its terminal and retry.",
      );
    if (await listening())
      throw Error(
        "Stop the local server in its terminal and retry. Do not deploy yet.",
      );
  }
  let pending = 0;
  for (const file of readdirSync(directory).filter((f) =>
    f.endsWith(".sqlite"),
  )) {
    const db = new DatabaseSync(directory + "/" + file, { readOnly: true });
    pending += Number(db.prepare("SELECT count(*) AS n FROM pending").get().n);
    db.close();
  }
  if (pending)
    throw Error(
      pending +
        " unsynced deliveries. Run npm run local, allow sync, then repeat handoff.",
    );
  console.log(
    "Local port idle. No queued deliveries. Keep local simulators stopped while Railway is running.",
  );
} else {
  if (await listening()) throw Error("Local port already in use.");
  if (existsSync(signal)) unlinkSync(signal);
  const { createApp } = await import("../server/app.ts");
  const app = await createApp();
  app.server.listen(port, "127.0.0.1");
  await once(app.server, "listening");
  app.start();
  console.log("Krikbuzz started on http://localhost:" + port);
  let closing = false;
  async function stop() {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    await app.close();
    if (existsSync(signal)) unlinkSync(signal);
    process.exit(0);
  }
  const timer = setInterval(() => {
    if (existsSync(signal)) void stop();
  }, 400);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
