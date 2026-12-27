import { test, expect } from "vitest";
import request from "supertest";
import { createApp } from "../server/app";
import { clientIp } from "../server/relay";
import type { Request } from "express";

test("only use Railway client address in Railway mode", () => {
  const req = { ip: "127.0.0.1", get: () => "192.0.2.1" } as unknown as Request;
  expect(clientIp(req, {})).toBe("127.0.0.1");
  expect(clientIp(req, { RAILWAY_PUBLIC_DOMAIN: "test" })).toBe("192.0.2.1");
});
test("50 fans can register, chat, ask, predict together and retrieve final rankings and ordered history", async () => {
  const instance = await createApp(true);
  try {
    const api = request(instance.app);
    const match = "/api/matches/demo";
    const fans = await Promise.all(
      Array.from({ length: 50 }, async (_, i) => {
        const name = "Fan " + i;
        const r = await api
          .post("/api/auth/signup")
          .send({
            name,
            email: "fan" + i + "@example.org",
            password: "test-password",
          })
          .expect(200);
        return { name, token: r.body.token };
      }),
    );
    await Promise.all(
      fans.map(async ({ name, token }) => {
        const post = (route: string) =>
          api.post(match + route).auth(token, { type: "bearer" });
        await post("/predictions")
          .send({ innings: 1, over: 1, bucket: "6-10" })
          .expect(200);
        await post("/chat")
          .send({ text: "Great game " + name })
          .expect(200);
        await post("/ask").send({ question: "What is the score?" }).expect(200);
      }),
    );
    expect((await api.get(match + "/chat")).body.messages).toHaveLength(50);
    for (let i = 0; i < 36; i++) await instance.tick("1");
    for (let i = 0; i < 20; i++) await instance.tick("W");
    const old = (await api.get(match + "/leaderboard?cycle=1").expect(200)).body
      .leaderboard;
    expect(old).toHaveLength(50);
    expect(old.every((row: any) => row.points === 10)).toBe(true);
    expect((await api.get(match + "/leaderboard")).body.leaderboard).toEqual(
      [],
    );
    await api.get(match + "/leaderboard?cycle=3").expect(400);
    const page = async (n: number) =>
      (
        await api.get(match + "/history?before=" + n).expect(200)
      ).body.balls.map((b: any) => b.seq);
    const last = await page(57);
    await instance.tick("4");
    expect(last).toHaveLength(30);
    expect([...(await page(last[0])), ...last]).toEqual(
      Array.from({ length: 56 }, (_, i) => i + 1),
    );
    await api.get(match + "/history?before=-1").expect(400);
  } finally {
    await instance.close();
  }
}, 60000);
