import { pushService, subscription, recap } from "./bonus";
import { publisher } from "./relay";
import "dotenv/config";
import { DeliveryJournal } from "./journal";
import express, { type RequestHandler } from "express";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { WebSocketServer, WebSocket } from "ws";
import { z, ZodError } from "zod";
import { database, type Query } from "./db";
import { ai, describe } from "./ai";
import {
  deliver,
  generate,
  predictFor,
  buckets,
  points,
  type State,
  type Outcome,
} from "../shared/cricket";
const env = process.env;
function fail(status: number, message: string): never {
  throw Object.assign(Error(message), { status });
}
export async function createApp(testing = false) {
  const prod = !testing && env.NODE_ENV === "production";
  if (prod && (!env.JWT_SECRET || env.JWT_SECRET.length < 32))
    throw Error("Set JWT_SECRET to at least 32 random characters");
  const secret = env.JWT_SECRET || randomBytes(32).toString("hex");
  const db = await database(testing),
    q = db.query,
    bot = await ai(q, testing);
  const push = pushService(q, testing);
  const redis = await publisher(testing ? env.TEST_REDIS_URL : env.REDIS_URL);
  const app = express(),
    server = createServer(app);
  const hub = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });
  app.disable("x-powered-by");
  app.use(express.json({ limit: "8kb" }));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  if (testing || (env.ADMIN_EMAIL && env.ADMIN_PASSWORD)) {
    const email = testing
      ? "admin@example.org"
      : env.ADMIN_EMAIL!.toLowerCase();
    if (!testing && env.ADMIN_PASSWORD!.length < 8)
      throw Error("Set ADMIN_PASSWORD to at least 8 characters");
    const hash = await bcrypt.hash(
      testing ? "password" : env.ADMIN_PASSWORD!,
      10,
    );
    const seeded = await q(
      "INSERT INTO users(email,hash,name,role) VALUES($1,$2,'Admin','admin') ON CONFLICT(email) DO UPDATE SET hash=excluded.hash WHERE users.role='admin' RETURNING id",
      [email, hash],
    );
    if (!seeded.length)
      throw Error(
        "Admin email already belongs to a fan. Use a separate address.",
      );
  }
  async function state(query: Query = q, lock = false): Promise<State> {
    return (
      await query(
        "SELECT state FROM matches WHERE id='demo'" +
          (lock ? " FOR UPDATE" : ""),
      )
    )[0].state;
  }
  async function balls(since: number, until = 2147483647, limit = 2147483647) {
    return (
      await q(
        "SELECT event,commentary FROM balls WHERE match='demo' AND seq>$1 AND seq<=$2 ORDER BY seq LIMIT $3",
        [since, until, limit],
      )
    ).map(({ event, commentary }) => ({
      ...event,
      commentary: commentary || describe(event),
    }));
  }
  // Only this simulator writes balls. Serve reconnect bursts without competing
  // with the next delivery for database connections.
  let current = await state();
  // Keep the first scorecard available during a chase, including after restart
  // and while the durable queue is still syncing the innings change.
  let first: State | undefined =
    current.innings === 2
      ? (
          await q(
            "SELECT state FROM innings WHERE match='demo' AND cycle=$1 AND innings=1",
            [current.cycle],
          )
        )[0]?.state
      : undefined;
  function advance(r: ReturnType<typeof deliver>) {
    if (r.ended) first = r.final.innings === 1 ? r.final : undefined;
    current = r.next;
  }
  const recent = await balls(Math.max(0, current.seq - 250), current.seq);
  async function replay(since: number, until: number, limit = 2147483647) {
    const tail = recent.filter((b) => b.seq > since && b.seq <= until);
    const high = tail.length ? tail[0].seq - 1 : until;
    const history = since < high ? await balls(since, high, limit) : [];
    return history.concat(tail).slice(0, limit);
  }
  async function ranks(cycle: number) {
    return q(
      "SELECT u.name,sum(p.points)::int points,count(*) FILTER(WHERE p.points=10)::int correct FROM predictions p JOIN users u ON p.uid=u.id WHERE p.match='demo' AND p.cycle=$1 AND p.points IS NOT NULL GROUP BY u.id ORDER BY points DESC,correct DESC,min(p.id) LIMIT 100",
      [cycle],
    );
  }
  const sockets = new Map<WebSocket, string[] | null>(),
    alive = new Set<WebSocket>();
  function send(ws: WebSocket, msg: string) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > 2048 * 1024)
      return ws.close(1013, "Reconnect to replay");
    ws.send(msg);
  }
  function broadcast(data: any) {
    const msg = JSON.stringify(data);
    redis?.publish(msg);
    for (const [ws, buffer] of sockets)
      if (buffer) {
        if (buffer.length > 500) ws.terminate();
        else buffer.push(msg);
      } else send(ws, msg);
  }
  const heartbeat = setInterval(() => {
    for (const ws of sockets.keys()) {
      if (!alive.delete(ws)) ws.terminate();
      else ws.ping();
    }
  }, 25000);
  const cursor = z.coerce.number().int().min(0).max(2147483647);
  hub.on("connection", (ws, req) => {
    const params = new URL(req.url!, "http://localhost").searchParams,
      since = cursor.safeParse(params.get("since") || 0);
    if (params.get("matchId") !== "demo" || !since.success)
      return ws.close(1008, "Invalid match or cursor");
    const buffer: string[] = [];
    sockets.set(ws, buffer);
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      sockets.delete(ws);
      alive.delete(ws);
    });
    void (async () => {
      let last = since.data;
      const high = current.seq;
      if (last > high) return ws.close(1008, "Future cursor");
      while (last < high && ws.readyState === WebSocket.OPEN) {
        const page = await replay(last, high, 250);
        if (!page.length) throw Error("Missing replay");
        for (const b of page) {
          send(ws, JSON.stringify(b));
          last = b.seq;
        }
        while (
          ws.bufferedAmount > 512 * 1024 &&
          ws.readyState === WebSocket.OPEN
        )
          await new Promise((r) => setTimeout(r, 10));
      }
      if (!sockets.has(ws)) return;
      for (const msg of buffer) {
        const data = JSON.parse(msg);
        if (data.type !== "ball" || data.seq > high) send(ws, msg);
      }
      sockets.set(ws, null);
    })().catch(() => ws.close(1011, "Replay interrupted"));
  });
  let chain = Promise.resolve(),
    closing = false;
  const jobs = new Set<Promise<void>>();
  function background(work: Promise<void>) {
    const task = work.catch(() =>
      console.warn("Background task could not finish"),
    );
    jobs.add(task);
    void task.finally(() => jobs.delete(task));
  }
  async function finishInnings(final: State) {
    const summary = await bot.summarize(final);
    await q(
      "INSERT INTO summaries VALUES('demo',$1,$2,$3) ON CONFLICT DO NOTHING",
      [final.cycle, final.innings, JSON.stringify(summary)],
    );
    broadcast({ type: "summary", summary });
  }
  // Recover the latest recap if the process stopped after archiving the innings.
  if (!testing)
    background(
      (async () => {
        const [last] = await q(
          "SELECT i.state,s.recap FROM innings i LEFT JOIN summaries s USING(match,cycle,innings) WHERE i.match='demo' ORDER BY i.cycle DESC,i.innings DESC LIMIT 1",
        );
        if (last && !last.recap) await finishInnings(last.state);
      })(),
    );
  let synced = current.seq;
  async function persist(result: ReturnType<typeof deliver>) {
    const b = result.event;
    const scores = buckets.map((bucket) =>
      result.completed ? points(bucket, result.final.lastOver!) : 0,
    );
    // This single statement is atomic. Only a successful advance can insert a
    // ball, settle predictions or archive a completed innings.
    const inserted = await q(
      `
        WITH advanced AS (
          UPDATE matches SET state=$1::jsonb
          WHERE id='demo' AND (state->>'seq')::int=$2::int - 1
          RETURNING id
        ), archive AS (
          INSERT INTO innings(match,cycle,innings,state)
          SELECT id,$3::int,$4::int,$7::jsonb FROM advanced WHERE $8::boolean
        ), settle AS (
          UPDATE predictions p SET points=CASE bucket
            WHEN '0-5' THEN $10::int WHEN '6-10' THEN $11::int ELSE $12::int END
          FROM advanced WHERE $9::boolean AND p.match=advanced.id
            AND cycle=$3::int AND innings=$4::int AND over_no=$5::int AND points IS NULL
        )
        INSERT INTO balls(match,seq,cycle,innings,over_no,event)
        SELECT id,$2::int,$3::int,$4::int,$5::int,$6::jsonb FROM advanced RETURNING seq
      `,
      [
        JSON.stringify(result.next),
        b.seq,
        b.cycle,
        b.innings,
        b.over,
        JSON.stringify(b),
        result.ended ? JSON.stringify(result.final) : null,
        result.ended,
        result.completed || result.ended,
        ...scores,
      ],
    );
    if (!inserted.length) {
      // A lost commit acknowledgement must not award points twice.
      const previous = await q(
        "SELECT event FROM balls WHERE match='demo' AND seq=$1",
        [b.seq],
      );
      if (
        previous[0]?.event.createdAt !== b.createdAt ||
        previous[0]?.event.outcome !== b.outcome
      )
        throw Error("Another writer owns the match");
    }
    synced = b.seq;
    if (result.ended) background(finishInnings(result.final));
    const live = recent.find((event) => event.seq === b.seq);
    if (live?.commentary && live.commentary !== describe(b)) {
      await q("UPDATE balls SET commentary=$1 WHERE match='demo' AND seq=$2", [
        live.commentary,
        b.seq,
      ]);
    }
    if (
      journal &&
      (result.completed || result.ended) &&
      current.cycle === result.next.cycle
    )
      void ranks(current.cycle)
        .then((leaderboard) => broadcast({ type: "leaderboard", leaderboard }))
        .catch(console.error);
  }
  const journal: DeliveryJournal | null =
    !testing && env.DATABASE_URL
      ? new DeliveryJournal(env.DATABASE_URL, persist)
      : null;
  for (const r of journal?.rows() || []) {
    if (r.event.seq <= current.seq) continue;
    if (r.event.seq !== current.seq + 1)
      throw Error("Gap in pending deliveries");
    advance(r);
    recent.push({ ...r.event, commentary: describe(r.event) });
    if (recent.length > 250) recent.shift();
  }
  journal?.start();
  function tick(outcome: Outcome = generate()) {
    const job = chain.then(async () => {
      if (current.seq - synced >= 250)
        throw Error("Delivery queue full. Restore database connectivity.");
      const result = deliver(current, outcome);
      const b = result.event;
      if (journal) journal.append(result);
      else await persist(result);
      advance(result);
      b.commentary = describe(b);
      recent.push(b);
      if (recent.length > 250) recent.shift();
      broadcast(b);
      if (b.isWicket) background(push.notify(b));
      broadcast({ type: "state", state: result.next });
      const task = bot
        .commentary(b)
        .then(async (text) => {
          if (text !== b.commentary && !closing) {
            b.commentary = text;
            broadcast({ type: "commentary", seq: b.seq, text });
            if (b.seq <= synced)
              await q(
                "UPDATE balls SET commentary=$1 WHERE match='demo' AND seq=$2",
                [text, b.seq],
              );
          }
        })
        .catch(console.error);
      jobs.add(task);
      void task.finally(() => jobs.delete(task));
      if (!journal && (result.completed || result.ended))
        broadcast({
          type: "leaderboard",
          leaderboard: await ranks(result.next.cycle),
        });
      return b;
    });
    chain = job.then(
      () => {},
      () => {},
    );
    return job;
  }
  const limits = new Map<string, number[]>();
  function limited(key: string, max: number, ms: number) {
    const now = Date.now(),
      hits = (limits.get(key) || []).filter((t) => now - t < ms);
    if (hits.length >= max) fail(429, "Too many requests. Try again shortly.");
    limits.set(key, [...hits, now]);
  }
  const sweep = setInterval(() => {
    for (const [key, h] of limits)
      if (Date.now() - h.at(-1)! > 60000) limits.delete(key);
  }, 60000);
  const auth: RequestHandler = async (req, res, next) => {
    let uid;
    try {
      uid = Number(
        (
          jwt.verify(
            req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] || "",
            secret,
          ) as jwt.JwtPayload
        ).sub,
      );
    } catch {
      fail(401, "Sign in first");
    }
    res.locals.user = (
      await q("SELECT id,name,role FROM users WHERE id=$1", [uid])
    )[0];
    if (!res.locals.user) fail(401, "Invalid account");
    next();
  };
  app.get("/api/health", (_, res) => res.json({ status: "ok" }));
  const login = z.object({
    email: z.string().trim().email().max(254).toLowerCase(),
    password: z
      .string()
      .min(6)
      .max(72)
      .refine((v) => Buffer.byteLength(v) <= 72),
  });
  for (const path of ["signup", "login"])
    app.post("/api/auth/" + path, async (req, res) => {
      limited("auth" + req.ip, 60, 60000);
      const { email, password } = login.parse(req.body);
      let user;
      if (path === "signup") {
        const name = z.string().trim().min(1).max(50).parse(req.body.name);
        user = (
          await q(
            "INSERT INTO users(email,hash,name,role) VALUES($1,$2,$3,'fan') ON CONFLICT DO NOTHING RETURNING id,email,name,role",
            [email, await bcrypt.hash(password, 10), name],
          )
        )[0];
        if (!user) fail(409, "Email already registered");
      } else {
        const row = (await q("SELECT * FROM users WHERE email=$1", [email]))[0];
        if (!row || !(await bcrypt.compare(password, row.hash)))
          fail(401, "Invalid email or password");
        const { hash, ...safe } = row;
        user = safe;
      }
      res.json({
        user,
        token: jwt.sign({ sub: String(user.id) }, secret, { expiresIn: "24h" }),
      });
    });
  app.get("/api/matches", async (_, res) =>
    res.json({
      matches: [
        {
          id: "demo",
          teams: ["India", "Australia"],
          status: "live",
          state: current,
        },
      ],
    }),
  );
  app.get("/api/admin/ai/status", auth, (_, res) => {
    if (res.locals.user.role !== "admin") fail(403, "Admin only");
    res.json(bot.status());
  });
  const base = "/api/matches/:id";
  app.use(base, (req, _res, next) => {
    if (req.params.id !== "demo") fail(404, "Match not found");
    next();
  });
  app.get(base + "/push/key", (_, res) => res.json({ publicKey: push.key }));
  app.post(base + "/push", async (req, res) => {
    limited("push" + req.ip, 30, 60000);
    if (!push.key) fail(503, "Push is not configured");
    const { endpoint, keys } = subscription.parse(req.body);
    await q(
      "INSERT INTO push_subscriptions(endpoint,match,keys) VALUES($1,'demo',$2) ON CONFLICT(endpoint) DO UPDATE SET keys=excluded.keys,refreshed_at=now()",
      [endpoint, JSON.stringify(keys)],
    );
    res.json({ subscribed: true });
  });
  app.delete(base + "/push", async (req, res) => {
    const endpoint = push.endpoint.parse(req.body?.endpoint);
    await q("DELETE FROM push_subscriptions WHERE endpoint=$1", [endpoint]);
    res.json({ subscribed: false });
  });
  app.get(base + "/innings", async (req, res) => {
    const rows = await q(
      "SELECT i.state,s.recap FROM innings i LEFT JOIN summaries s USING(match,cycle,innings) WHERE i.match='demo' ORDER BY i.cycle DESC,i.innings DESC LIMIT 6",
    );
    res.json({
      innings: rows.map(({ state, recap: saved }) => {
        const { facts, ...fallback } = recap(state);
        return { state, summary: saved || fallback };
      }),
    });
  });
  app.get(base + "/summary", async (_, res) => {
    const [row] = await q(
      "SELECT i.state,s.recap FROM innings i LEFT JOIN summaries s USING(match,cycle,innings) WHERE i.match='demo' ORDER BY i.cycle DESC,i.innings DESC LIMIT 1",
    );
    if (!row) return res.json({ summary: null, highlights: [] });
    const { facts, ...fallback } = recap(row.state);
    res.json(row.recap || fallback);
  });
  app.get(base, async (_, res) => {
    const s = current;
    res.json({
      id: "demo",
      state: s,
      balls: recent.slice(-60),
      ai: bot.enabled,
      updatedAt: Date.now(),
    });
  });
  app.get(base + "/balls", async (req, res) =>
    res.json({
      balls: await replay(cursor.parse(req.query.since ?? 0), current.seq),
    }),
  );
  app.post(base + "/simulate", auth, async (_, res) => {
    if (res.locals.user.role !== "admin") fail(403, "Admin only");
    res.json(await tick());
  });
  app.post(base + "/predictions", auth, async (req, res) => {
    const { innings, over, bucket } = z
      .object({
        innings: z.number().int().min(1).max(2),
        over: z.number().int().min(1).max(20),
        bucket: z.enum(buckets),
      })
      .parse(req.body);
    await db.transaction(async (tx) => {
      const s = await state(tx, true),
        target = predictFor(current);
      if (s.seq !== current.seq) fail(409, "Score is syncing. Please retry.");
      if (target?.innings !== innings || target.over !== over)
        fail(409, "Prediction window closed");
      const rows = await tx(
        "INSERT INTO predictions(uid,match,cycle,innings,over_no,bucket) VALUES($1,'demo',$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id",
        [res.locals.user.id, s.cycle, innings, over, bucket],
      );
      if (!rows.length) fail(409, "Prediction already submitted");
    });
    res.json({ innings, over, bucket });
  });
  app.get(base + "/predictions/me", auth, async (_, res) =>
    res.json({
      predictions: await q(
        "SELECT innings,over_no AS \"over\",bucket,points FROM predictions WHERE match='demo' AND uid=$1 AND cycle=$2",
        [res.locals.user.id, (await state()).cycle],
      ),
    }),
  );
  app.get(base + "/leaderboard", async (_, res) =>
    res.json({ leaderboard: await ranks(current.cycle) }),
  );
  app.get(base + "/chat", async (_, res) =>
    res.json({
      messages: (
        await q(
          "SELECT c.id,u.name,c.body AS text FROM chat_messages c JOIN users u ON u.id=c.uid WHERE match='demo' ORDER BY c.id DESC LIMIT 50",
        )
      ).reverse(),
    }),
  );
  app.post(base + "/chat", auth, async (req, res) => {
    const text = z.string().trim().min(1).max(300).parse(req.body.text),
      { id, name } = res.locals.user;
    limited("chat" + id, 5, 10000);
    const ok = await bot.moderate(text);
    if (ok === null) fail(503, "Moderation unavailable. Try again later.");
    if (!ok) fail(422, "Please keep the chat respectful.");
    const [row] = await q(
      "INSERT INTO chat_messages(match,uid,body) VALUES('demo',$1,$2) RETURNING id",
      [id, text],
    );
    const message = { id: row.id, name, text };
    broadcast({ type: "chat", message });
    res.json(message);
  });
  app.post(base + "/ask", async (req, res) => {
    limited("ask" + req.ip, 60, 60000);
    res.json({
      answer: await bot.ask(
        current,
        z.string().trim().min(1).max(250).parse(req.body.question),
        { first, lastBall: recent.at(-1) },
      ),
    });
  });
  app.use("/api", () => fail(404, "Route not found"));
  app.use(express.static("dist"));
  app.use(((err, req, res, next) => {
    const status = err instanceof ZodError ? 400 : err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({
      error:
        status === 400
          ? "Check your input and try again."
          : status === 500
            ? "Service unavailable"
            : err.message,
    });
  }) as express.ErrorRequestHandler);
  let timer: NodeJS.Timeout | undefined;
  return {
    server,
    app,
    tick,
    start: () => {
      timer = setInterval(() => {
        void tick().catch(console.error);
      }, 2500);
    },
    close: async () => {
      closing = true;
      clearInterval(timer);
      clearInterval(heartbeat);
      clearInterval(sweep);
      for (const socket of hub.clients) socket.terminate();
      hub.close();
      server.close();
      await chain;
      await Promise.allSettled(jobs);
      await journal?.close();
      redis?.close();
      await db.close();
    },
  };
}
