import type { Express, Request, RequestHandler } from "express";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import {
  generateRegistrationOptions,
  generateAuthenticationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import type { Query } from "./db";

function reject(status: number, message: string): never {
  throw Object.assign(Error(message), { status });
}
const credentials = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z
    .string()
    .min(6)
    .max(72)
    .refine((p) => Buffer.byteLength(p) <= 72),
});
const base = "/api/auth";
export function installAuth(
  app: Express,
  q: Query,
  secret: string,
  limited: (key: string, max: number, ms: number) => void,
  env: NodeJS.ProcessEnv,
) {
  const url = env.SUPABASE_URL?.replace(/\/$/, "");
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  const enabled = !!(
    url &&
    /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
    key?.startsWith("sb_publishable_")
  );
  const published =
    env.APP_ORIGIN ||
    (env.RAILWAY_PUBLIC_DOMAIN ? "https://" + env.RAILWAY_PUBLIC_DOMAIN : "");
  const production = env.NODE_ENV === "production";
  const challenges = new Map<
    string,
    { expiry: number; challenge: string; origin: string; uid?: number }
  >();
  function origin(req: Request) {
    const origin = req.get("origin") || "";
    if (
      published &&
      origin === new URL(published).origin &&
      origin.startsWith("https://")
    )
      return origin;
    if (!production && /^http:\/\/localhost(:\d+)?$/.test(origin))
      return origin;
    return reject(
      403,
      "Use the configured HTTPS domain or localhost for passkeys.",
    );
  }
  function issue(challenge: string, origin: string, uid?: number) {
    for (const [id, x] of challenges)
      if (x.expiry <= Date.now()) challenges.delete(id);
    if (challenges.size >= 1000) reject(429, "Please try again later.");
    const id = randomUUID();
    challenges.set(id, { expiry: Date.now() + 120000, challenge, origin, uid });
    return id;
  }
  function take(req: Request, uid?: number) {
    const id = z.string().uuid().parse(req.body.id);
    const x = challenges.get(id);
    challenges.delete(id);
    if (
      !x ||
      x.expiry <= Date.now() ||
      x.uid !== uid ||
      x.origin !== origin(req)
    )
      reject(401, "Passkey request expired. Try again.");
    return {
      expectedOrigin: x.origin,
      expectedRPID: new URL(x.origin).hostname,
      expectedChallenge: x.challenge,
      requireUserVerification: true,
    };
  }
  async function session(user: any) {
    const id = randomUUID();
    await q(
      "INSERT INTO auth_sessions(id,uid,expires) VALUES($1,$2,now()+interval '24 hours')",
      [id, user.id],
    );
    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
      token: jwt.sign({ sub: String(user.id), jti: id }, secret, {
        expiresIn: "24h",
      }),
    };
  }
  const auth: RequestHandler = async (req, res, next) => {
    let token: jwt.JwtPayload;
    try {
      token = jwt.verify(
        req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] || "",
        secret,
        { algorithms: ["HS256"] },
      ) as jwt.JwtPayload;
    } catch {
      reject(401, "Sign in first");
    }
    if (!token.jti || !token.sub) reject(401, "Sign in first");
    const user = (
      await q(
        "SELECT u.id,u.name,u.email,u.role FROM users u JOIN auth_sessions s ON s.uid=u.id WHERE u.id=$1 AND s.id=$2 AND s.expires>now()",
        [Number(token.sub), token.jti],
      )
    )[0];
    if (!user) reject(401, "Sign in first");
    res.locals.user = user;
    res.locals.session = token.jti;
    next();
  };
  app.use(base, (req, _res, next) => {
    if (req.method === "POST") limited("auth" + req.ip, 60, 60000);
    next();
  });
  for (const path of ["signup", "login"])
    app.post(base + "/" + path, async (req, res) => {
      const { email, password } = credentials.parse(req.body);
      let user;
      if (path === "signup") {
        const name = z.string().trim().min(1).max(50).parse(req.body.name);
        user = (
          await q(
            "INSERT INTO users(email,hash,name,role) VALUES($1,$2,$3,'fan') ON CONFLICT DO NOTHING RETURNING id,email,name,role",
            [email, await bcrypt.hash(password, 10), name],
          )
        )[0];
        if (!user)
          reject(
            409,
            "Email already registered. Sign in with your original method.",
          );
      } else {
        user = (await q("SELECT * FROM users WHERE email=$1", [email]))[0];
        if (
          !user ||
          user.hash === "external" ||
          !(await bcrypt.compare(password, user.hash))
        )
          reject(401, "Invalid email or password. Check your sign-in method.");
      }
      res.json(await session(user));
    });
  app.get(base + "/me", auth, (_, res) => res.json({ user: res.locals.user }));
  app.post(base + "/logout", auth, async (req, res) => {
    if (req.body?.all === true)
      await q("DELETE FROM auth_sessions WHERE uid=$1", [res.locals.user.id]);
    else await q("DELETE FROM auth_sessions WHERE id=$1", [res.locals.session]);
    res.json({ ok: true });
  });
  // Supabase is an identity provider only. Its tokens never authorize match routes.
  let config:
    { expires: number; external: Record<string, boolean> } | undefined;
  app.get(base + "/options", async (_, res) => {
    if (!enabled) return res.json({ providers: [] });
    if (!config || config.expires < Date.now()) {
      try {
        const r = await fetch(url + "/auth/v1/settings", {
          headers: { apikey: key! },
          signal: AbortSignal.timeout(4500),
          redirect: "error",
        });
        if (!r.ok) throw Error();
        const settings = (await r.json()) as {
          external: Record<string, boolean>;
        };
        config = { expires: Date.now() + 60000, external: settings.external };
      } catch {
        if (!config) return res.json({ providers: [], unavailable: true });
      }
    }
    res.json({
      url,
      key,
      providers: ["google", "github", "email"].filter(
        (k) => config?.external?.[k] === true,
      ),
    });
  });
  app.post(base + "/supabase", async (req, res) => {
    if (!enabled) reject(503, "Supabase sign-in unavailable.");
    const token = z.string().min(20).max(7000).parse(req.body.accessToken);
    const response = await fetch(url + "/auth/v1/user", {
      headers: { apikey: key!, Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(6000),
      redirect: "error",
    }).catch(() => reject(503, "Sign-in temporarily unavailable."));
    if (!response.ok)
      reject(
        response.status >= 500 ? 503 : 401,
        "Could not verify your Supabase session.",
      );
    const info = (await response.json()) as any;
    if (
      !info.email_confirmed_at ||
      info.is_anonymous ||
      !info.email ||
      !info.id
    )
      reject(401, "Verify your email to continue.");
    const email = credentials.shape.email.parse(info.email);
    const subject = z.string().uuid().parse(info.id);
    const name =
      String(
        info.user_metadata?.full_name ||
          info.user_metadata?.name ||
          email.split("@")[0],
      )
        .trim()
        .slice(0, 50) || "Fan";
    const find = async () =>
      (
        await q(
          "SELECT u.* FROM users u JOIN auth_identities i ON u.id=i.uid WHERE i.subject=$1 AND u.role='fan'",
          [subject],
        )
      )[0];
    let user = await find();
    if (!user) {
      // Never use a shared email alone to link a password account or elevate a role.
      const prior = (
        await q("SELECT id,hash,role FROM users WHERE email=$1", [email])
      )[0];
      if (prior) {
        if (prior.role !== "fan" || prior.hash === "external")
          reject(409, "Use the original sign-in method for this account.");
        if (!req.body.password)
          return res
            .status(409)
            .json({
              needsPassword: true,
              error:
                "Enter your original Krikbuzz password to link this email.",
            });
        const pw = credentials.shape.password.parse(req.body.password);
        if (!(await bcrypt.compare(pw, prior.hash)))
          reject(401, "Incorrect account password.");
        await q(
          "INSERT INTO auth_identities(subject,uid) VALUES ($1,$2) ON CONFLICT DO NOTHING",
          [subject, prior.id],
        );
      } else {
        await q(
          "WITH created AS (INSERT INTO users(email,hash,name,role) VALUES($1,'external',$2,'fan') ON CONFLICT DO NOTHING RETURNING id) INSERT INTO auth_identities(subject,uid) SELECT $3,id FROM created",
          [email, name, subject],
        );
      }
      user = await find();
      if (!user) reject(409, "This account already uses another identity.");
    }
    res.json(await session(user));
  });
  app.get(base + "/passkeys", auth, async (_, res) =>
    res.json({
      keys: await q(
        "SELECT id,created_at FROM passkeys WHERE uid=$1 ORDER BY created_at DESC",
        [res.locals.user.id],
      ),
    }),
  );
  app.post(base + "/passkeys/remove", auth, async (req, res) => {
    await q("DELETE FROM passkeys WHERE uid=$1 AND id=$2", [
      res.locals.user.id,
      z.string().max(1500).parse(req.body.id),
    ]);
    res.json({ ok: true });
  });
  app.post(base + "/passkeys/register/options", auth, async (req, res) => {
    const site = origin(req),
      u = res.locals.user;
    const existing = await q("SELECT id FROM passkeys WHERE uid=$1", [u.id]);
    if (existing.length >= 10) reject(409, "Passkey limit reached.");
    const options = await generateRegistrationOptions({
      rpName: "Krikbuzz Live",
      rpID: new URL(site).hostname,
      userName: u.email,
      userDisplayName: u.name,
      excludeCredentials: existing.map((x) => ({ id: x.id })),
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "required",
      },
    });
    res.json({ id: issue(options.challenge, site, u.id), options });
  });
  app.post(base + "/passkeys/register/verify", auth, async (req, res) => {
    const check = take(req, res.locals.user.id);
    const result = await verifyRegistrationResponse({
      ...check,
      response: req.body.response,
    }).catch(() => reject(400, "Invalid passkey registration."));
    if (!result.verified || !result.registrationInfo)
      reject(400, "Passkey verification failed.");
    const { credential } = result.registrationInfo;
    const rows = await q(
      "INSERT INTO passkeys(id,uid,key_data,sign_count) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id",
      [
        credential.id,
        res.locals.user.id,
        Buffer.from(credential.publicKey).toString("base64url"),
        credential.counter,
      ],
    );
    if (!rows.length) reject(409, "This passkey is already registered.");
    res.json({ ok: true });
  });
  app.post(base + "/passkeys/login/options", async (req, res) => {
    const site = origin(req);
    const options = await generateAuthenticationOptions({
      rpID: new URL(site).hostname,
      userVerification: "required",
    });
    res.json({ id: issue(options.challenge, site), options });
  });
  app.post(base + "/passkeys/login/verify", async (req, res) => {
    const check = take(req);
    const id = z.string().max(1500).parse(req.body.response?.id);
    const row = (
      await q(
        "SELECT u.id,u.email,u.name,u.role,k.key_data,k.sign_count FROM passkeys k JOIN users u ON u.id=k.uid WHERE k.id=$1",
        [id],
      )
    )[0];
    if (!row) reject(401, "Unknown passkey.");
    const result = await verifyAuthenticationResponse({
      ...check,
      response: req.body.response,
      credential: {
        id,
        publicKey: Buffer.from(row.key_data, "base64url"),
        counter: Number(row.sign_count),
      },
    }).catch(() => reject(401, "Passkey verification failed."));
    if (!result.verified) reject(401, "Passkey verification failed.");
    const changed = await q(
      "UPDATE passkeys SET sign_count=$1 WHERE id=$2 AND sign_count=$3 RETURNING id",
      [result.authenticationInfo.newCounter, id, row.sign_count],
    );
    if (!changed.length) reject(401, "Try signing in again.");
    res.json(await session(row));
  });
  return auth;
}
