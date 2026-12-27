import { it, expect, beforeAll, afterAll, describe } from "vitest";
import request from "supertest";
import { createApp } from "../server/app";
import {
  initial,
  deliver,
  rate,
  over,
  buckets,
  points,
  predictFor,
} from "../shared/cricket";
import { answer } from "../server/ai";
describe("Cricket rules", () => {
  it("counts extras but only legal balls advance overs", () => {
    let s = initial();
    for (const b of ["Wd", "Nb", "4", "1", "W", "0", "0", "0"] as const)
      s = deliver(s, b).next;
    expect(s).toMatchObject({
      runs: 7,
      legalBalls: 6,
      extras: 2,
      wickets: 1,
      lastOver: 7,
      fours: 1,
    });
    expect(rate(s)).toBe("7.00");
    expect(over(s)).toBe(2);
    expect(s.bat[0].runs).toBe(5);
    expect(answer(s, "top")).toContain("5 runs");
  });
  it("scores all buckets including boundaries", () => {
    expect(
      [0, 5, 6, 10, 11, 20].map((n) => buckets.map((b) => points(b, n))),
    ).toEqual([
      [10, 3, 0],
      [10, 3, 0],
      [3, 10, 3],
      [3, 10, 3],
      [0, 3, 10],
      [0, 3, 10],
    ]);
  });
  it("rolls innings and match with an uninterrupted cursor", () => {
    let s = initial();
    for (let i = 0; i < 120; i++) s = deliver(s, "0").next;
    expect(s).toMatchObject({ innings: 2, target: 1, seq: 120 });
    expect(deliver(s, "Wd").next).toMatchObject({
      cycle: 2,
      seq: 121,
      innings: 1,
    });
    for (let i = 0; i < 10; i++) s = deliver(s, "W").next;
    expect(s.cycle).toBe(2);
    expect(predictFor(s)?.over).toBe(1);
  });
});
let instance: Awaited<ReturnType<typeof createApp>>;
const base = "/api/matches/demo";
const http = () => request(instance.app);
let bearer = "";
beforeAll(async () => {
  instance = await createApp(true);
}, 60000);
afterAll(async () => instance?.close());
it("health, roles and unique emails", async () => {
  expect((await http().get("/api/health")).body).toEqual({ status: "ok" });
  const signup = {
    email: "fan@example.com",
    password: "password",
    name: "Fan",
    role: "admin",
  };
  const { body } = await http()
    .post("/api/auth/signup")
    .send(signup)
    .expect(200);
  expect(body.user.role).toBe("fan");
  expect(body.user.hash).toBeUndefined();
  bearer = "Bearer " + body.token;
  await http().post("/api/auth/signup").send(signup).expect(409);
  await http().post("/api/auth/login").send(signup).expect(200);
  await http()
    .post(base + "/simulate")
    .expect(401);
  await http()
    .post(base + "/simulate")
    .set("Authorization", bearer)
    .expect(403);
  expect((await http().get("/api/matches")).body.matches[0].id).toBe("demo");
  await http().get("/api/matches/x").expect(404);
}, 20000);
it("locks on a wide, rejects duplicate submissions and settles once", async () => {
  const pick = () =>
    http()
      .post(base + "/predictions")
      .set("Authorization", bearer)
      .send({ innings: 1, over: 1, bucket: "6-10" });
  expect(
    (await Promise.all([pick(), pick()])).map((r) => r.status).sort(),
  ).toEqual([200, 409]);
  await instance.tick("Wd");
  await pick().expect(409);
  for (let n = 0; n < 6; n++) await instance.tick("1");
  expect(
    (await http().get(base + "/leaderboard")).body.leaderboard[0].points,
  ).toBe(10);
  expect(
    (
      await http()
        .get(base + "/predictions/me")
        .set("Authorization", bearer)
    ).body.predictions[0].points,
  ).toBe(10);
  expect(
    (await http().get(base + "/balls?since=5")).body.balls.map(
      (b: any) => b.seq,
    ),
  ).toEqual([6, 7]);
  await http()
    .get(base + "/balls?since=-3")
    .expect(400);
});
it("grounds answers and rejects unsupported requests", async () => {
  const ask = async (question: string) =>
    (
      await http()
        .post(base + "/ask")
        .send({ question })
    ).body.answer;
  expect(await ask("Who is the top scorer?")).toContain("3 runs");
  expect(await ask("Who will win?")).toContain("can't answer");
  expect(await ask("How many runs last match?")).toContain("can't answer");
});
it("limits chat per user and filters abuse", async () => {
  const message = (text: string) =>
    http()
      .post(base + "/chat")
      .set("Authorization", bearer)
      .send({ text });
  for (let i = 0; i < 5; i++) await message("Hello").expect(200);
  await message("Again").expect(429);
  const { body } = await http()
    .post("/api/auth/login")
    .send({ email: "admin@example.org", password: "password" })
    .expect(200);
  const admin = "Bearer " + body.token;
  await http()
    .post(base + "/chat")
    .set("Authorization", admin)
    .send({ text: "you idiot" })
    .expect(422);
  expect((await http().get(base + "/chat")).body.messages.length).toBe(5);
  await http()
    .post(base + "/simulate")
    .set("Authorization", admin)
    .expect(200);
});

it("exposes the exact public Ask contract without a token", async () => {
  const reply = await http()
    .post("/api/matches/demo/ask")
    .send({ question: "Who is the top scorer?" })
    .expect(200);
  expect(reply.body).toEqual({ answer: expect.any(String) });
  await http()
    .post(base + "/ask")
    .send({ prompt: "score" })
    .expect(400);
  await http()
    .post("/api/matches/missing/ask")
    .send({ question: "score" })
    .expect(404);
});
it("archives completed innings with three grounded highlights", async () => {
  for (let i = 0; i < 10; i++) await instance.tick("W");
  const r = await http()
    .get(base + "/summary")
    .expect(200);
  expect(r.body.highlights).toHaveLength(3);
  expect(r.body.summary).toContain("IND");
  const entries = await http()
    .get(base + "/innings")
    .expect(200);
  expect(entries.body.innings[0].state.wickets).toBe(10);
  expect(entries.body.innings[0].summary.highlights).toEqual(r.body.highlights);
  const leader = await http()
    .post(base + "/ask")
    .send({ question: "Top scorer by match currently" })
    .expect(200);
  expect(leader.body.answer).toContain("the match");
  expect(leader.body.answer).toMatch(/Sharma|Kumar/);
});
it("separates public push config from private data", async () => {
  const key = await http()
    .get(base + "/push/key")
    .expect(200);
  expect(key.body).toEqual({ publicKey: null });
  await http()
    .delete(base + "/push")
    .send({ endpoint: "http://localhost:3000" })
    .expect(400);
});

it("keeps provider diagnostics restricted to admins and omits keys", async () => {
  const route = "/api/admin/ai/status";
  await http().get(route).expect(401);
  await http().get(route).set("Authorization", bearer).expect(403);
  const { body } = await http()
    .post("/api/auth/login")
    .send({ email: "admin@example.org", password: "password" })
    .expect(200);
  const response = await http()
    .get(route)
    .set("Authorization", "Bearer " + body.token)
    .expect(200);
  expect(response.body).toEqual({
    day: expect.any(String),
    providers: [],
    lastSuccess: null,
  });
});
