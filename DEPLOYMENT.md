# Krikbuzz Live on a free account

Use one Node 24 service. It serves the React frontend from dist, the API under /api and the WebSocket hub at /ws. Source lives in client/, server/ and shared/. The simulator writes a delivery every 2.5 seconds. A static website alone cannot run this process.

## Active production deployment

[Open the match](https://krikbuzz-live-production-79ce1eb2.up.railway.app) or [check health](https://krikbuzz-live-production-79ce1eb2.up.railway.app/api/health). The Railway production service owns the Supabase demo match. Keep the local writer stopped. For isolated local development, use a separate checkout without a production .env and use embedded PostgreSQL.

On December 27, 2026 the public test delivered 1,570 live messages and replayed 30 across 50 clients. The maximum estimated live latency was 324.5 ms, p95 was 215.5 ms and clock uncertainty was 62.5 ms. Mobile Chrome verified offline scorecard reload and reconnection. These are single-run observations. Check Railway usage and Supabase database size before the January 11 demo.

## Try the sign-in options locally

Open http://localhost:3000/ after running `npm ci`, `npm run build` and `npm start` in the repository root. Skip starting the server if it is already running.

- Create a fan with email and password. Open My account to register a passkey. Sign out and choose Sign in with a passkey. Register separately on the public domain.
- Sign out revokes this Krikbuzz session on the server when online. If offline, it clears this tab only. Sign out on all devices needs connectivity. It revokes all Krikbuzz sessions for that user. A stale tab checks again on focus or its next authenticated request. Sessions expire after 24 hours. Tokens issued before the session table was introduced require a new login.
- Supabase Auth is optional. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY from your project. The latter must start with sb_publishable_. Only these public values and the enabled provider names go to the browser. Never paste secrets into chat or commit .env.
- The server verifies the Supabase user and requires a confirmed email. For an existing password fan, enter the original Krikbuzz password once to link the accounts. Admin login stays separate.

## Deploy from PowerShell

1. Create an empty [Railway](https://railway.com/) project with one empty service. Keep the [Free plan](https://docs.railway.com/pricing/free-plan). Generate a public domain in service networking and attach a persistent volume at `/app/.pending`. Keep one replica. Under Settings, use Railpack, set the build command to `npm run build`, start command to `npm start`, healthcheck path to `/api/health` and healthcheck timeout to 120 seconds. Set restart on failure with three retries. The local railway.toml is a legacy reference only. [Railway no longer accepts that file for new services](https://docs.railway.com/infrastructure-as-code). Check your plan and ensure the trial permits outbound connections to the Supabase session pooler on port 5432.
2. In the service Variables panel enter individual values without dotenv quotes. Use NODE_ENV=production, APP_ORIGIN=https://YOUR-DOMAIN with no trailing slash, DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN. Let Railway set PORT. Use the existing dedicated admin email if reusing the database. Generate a new JWT_SECRET locally with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Store it in the service and your password manager.
3. For DATABASE_URL use the Supabase session pooler on port 5432 with the URL-encoded database password and `?sslmode=verify-full&sslrootcert=server/supabase-ca.crt`. The service creates tables at startup. Omit both Supabase Auth variables unless you want email links. Database access only requires DATABASE_URL. Use FRESH_COMMENTARY=auto for viewer-only generation and up to three recent lines when fans return. For wicket alerts add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (your HTTPS URL). Generate a pair with `npm run push:keys` only if needed. Optional AI backups are in .env.example. Omit management tokens, service-role keys, REDIS_URL and PRIMARY_URL.
4. From the project root run `npx.cmd @railway/cli login` if needed, then `npx.cmd @railway/cli link`. Select the project, production environment and app service. Verify the target with `npx.cmd @railway/cli status`. Once the service is configured, run `npm.cmd run handoff` from the project root. It stops the local background demo started with `npm run local` and checks the delivery queues. For a regular `npm start` process, use Ctrl+C first. If queued deliveries remain, allow the local server to sync and repeat the handoff. Do not proceed while any simulator is writing to this database. Keep the original queue and backups until verified.

5. From the repository root run the [Railway CLI](https://docs.railway.com/cli/up) to publish the linked service. The upload ignores .env and local databases.

```powershell
npx.cmd @railway/cli up
```

6. Visit https://YOUR-DOMAIN/api/health and confirm the status is ok. Check that state.seq advances at /api/matches/demo, then run `npm.cmd run load -- https://YOUR-DOMAIN`. Try a new fan, passkey, logout, chat, prediction and Ask. Confirm AI and push availability. Monitor usage. Free services can sleep or exhaust monthly credits, and retained ball history consumes database storage. Check again before the evaluation.

## Optional Supabase email links

1. Under Supabase Authentication, [URL Configuration](https://supabase.com/docs/guides/auth/redirect-urls), set Site URL to the public HTTPS address. Allow both the exact public URL ending in / and http://localhost:3000/ for development.
2. Email links use PKCE, so open them in the browser and profile that started the request. The [default email service](https://supabase.com/docs/guides/auth/auth-smtp) only sends to team addresses. Configure custom SMTP for public email links or disable email in Supabase if this is a dedicated project that does not need it. Krikbuzz password signup works independently.
