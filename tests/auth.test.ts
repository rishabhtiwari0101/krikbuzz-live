import express from "express";
import request from "supertest";
import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { database } from "../server/db";
import { installAuth } from "../server/auth";
import { randomUUID } from "node:crypto";
const app = express();
let db: Awaited<ReturnType<typeof database>>;
beforeAll(async () => {
  db = await database(true);
  app.use(express.json());
  installAuth(app, db.query, "isolated test signing secret", () => {}, {
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example",
  });
  app.use(((err, req, res, next) =>
    res
      .status(err.status || 500)
      .json({ error: err.message })) as express.ErrorRequestHandler);
}, 20000);
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.close();
});
const post = (path: string) => request(app).post("/api/auth/" + path);
const me = (token: string) =>
  request(app).get("/api/auth/me").auth(token, { type: "bearer" });
const fan = {
  email: "a@example.org",
  name: "Alice",
  password: "test-password",
};
it("revokes one session or every session for the fan", async () => {
  const first = (await post("signup").send(fan).expect(200)).body.token;
  const login = async () =>
    (await post("login").send(fan).expect(200)).body.token;
  const second = await login();
  await post("logout").auth(first, { type: "bearer" }).send({}).expect(200);
  await me(first).expect(401);
  expect((await me(second).expect(200)).body.user.hash).toBeUndefined();
  const third = await login();
  await post("logout")
    .auth(second, { type: "bearer" })
    .send({ all: true })
    .expect(200);
  await me(second).expect(401);
  await me(third).expect(401);
});
it("checks provider confirmation, ownership and server roles", async () => {
  const info = {
    id: randomUUID(),
    email: "external@example.org",
    email_confirmed_at: "",
    app_metadata: { provider: "google" },
    user_metadata: { role: "admin" },
  };
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(
      url.endsWith("/settings")
        ? { external: { google: true, github: true, email: true } }
        : info,
    ),
  );
  expect((await request(app).get("/api/auth/options")).body.providers).toEqual([
    "email",
  ]);
  const exchange = (password?: string) =>
    post("supabase").send({ accessToken: "simulated-session-token", password });
  await exchange().expect(401);
  info.email_confirmed_at = new Date().toISOString();
  await exchange().expect(401);
  info.app_metadata.provider = "email";
  expect((await exchange().expect(200)).body.user.role).toBe("fan");
  info.id = randomUUID();
  info.email = "link@example.org";
  const account = (await post("signup").send({ ...fan, email: info.email }))
    .body.user;
  expect((await exchange().expect(409)).body.needsPassword).toBe(true);
  await exchange("incorrect").expect(401);
  expect((await exchange(fan.password).expect(200)).body.user.id).toBe(
    account.id,
  );
  expect((await exchange().expect(200)).body.user.id).toBe(account.id);
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [account.id]);
  await exchange(fan.password).expect(409);
});
