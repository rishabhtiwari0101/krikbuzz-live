# Krikbuzz Live on a free account

Use one Node 24 service. It serves the React frontend from dist, the API under /api and the WebSocket hub at /ws. Source lives in client/, server/ and shared/. The simulator writes a delivery every 2.5 seconds. A static website alone cannot run this process.

## Try the sign-in options locally

Open http://localhost:3000/ after running `npm ci`, `npm run build` and `npm start` in the repository root. Skip starting the server if it is already running.

- Create a fan with email and password. Open My account to register a passkey. Sign out and choose Sign in with a passkey. Register separately on the public domain.
- Sign out revokes this Krikbuzz session on the server when online. If offline, it clears this tab only. Sign out on all devices needs connectivity. It revokes all Krikbuzz sessions for that user. A stale tab checks again on focus or its next authenticated request. Sessions expire after 24 hours. Tokens issued before the session table was introduced require a new login.
- Supabase Auth is optional. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY from your project. The latter must start with sb_publishable_. Only these public values and the enabled provider names go to the browser. Never paste secrets into chat or commit .env.
- The server verifies the Supabase user and requires a confirmed email. For an existing password fan, enter the original Krikbuzz password once to link the accounts. Admin login stays separate.

## Deploy from PowerShell

1. Create an empty [Railway](https://railway.com/) project with one empty service. Keep the [Free plan](https://docs.railway.com/pricing/free-plan). Generate a public domain in service networking and attach a persistent volume at `/app/.pending`. Keep one replica. The included railway.toml builds and starts the service and checks /api/health.
2. In the service Variables panel enter individual values without dotenv quotes. Use NODE_ENV=production, APP_ORIGIN=https://YOUR-DOMAIN with no trailing slash, DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN. Let Railway set PORT. Use the existing dedicated admin email if reusing the database. Generate a new JWT_SECRET locally with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Store it in the service and your password manager.
3. For DATABASE_URL use the Supabase session pooler on port 5432 with the URL-encoded database password and `?sslmode=verify-full&sslrootcert=server/supabase-ca.crt`. The service creates tables at startup. Add the two public Supabase Auth values above. For wicket alerts add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (your HTTPS URL). Generate a pair with `npm run push:keys` only if needed. Optional AI backups are in .env.example. Omit management tokens, service-role keys, REDIS_URL and PRIMARY_URL.
4. Before switching hosts, stop the local writer with Ctrl+C in its terminal. Check for unsynced deliveries from the project root using the command below. If any remain, restart the original service with the same database and disk, let it sync, stop and recheck. Keep the queue and backups until verified. The local lock only covers processes sharing the same folder. Never run two simulator hosts against the same match.

```powershell
node -e "const fs=require('fs');for(const file of fs.readdirSync('.pending').filter(f=>f.endsWith('.sqlite'))){const db=new(require('node:sqlite').DatabaseSync)('.pending/'+file,{readOnly:true});console.log(db.prepare('select count(*) as pending from pending').get());db.close()}"
```

5. From the repository root run the [Railway CLI](https://docs.railway.com/cli/up) and select that project and service. The upload ignores .env and local databases.

```powershell
npx.cmd @railway/cli login
npx.cmd @railway/cli link
npx.cmd @railway/cli up
```

6. Visit https://YOUR-DOMAIN/api/health and confirm the status is ok. Check that state.seq advances at /api/matches/demo, then run `npm.cmd run load -- https://YOUR-DOMAIN`. Try a new fan, passkey, logout, chat, prediction and Ask. Confirm AI and push availability. Monitor usage. Free services can sleep or exhaust monthly credits, and retained ball history consumes database storage. Check again before the evaluation.

## Enable Google, GitHub or email links

1. Under Supabase Authentication, [URL Configuration](https://supabase.com/docs/guides/auth/redirect-urls), set Site URL to the public HTTPS address. Allow both the exact public URL ending in / and http://localhost:3000/ for development.
2. For [Google](https://supabase.com/docs/guides/auth/social-login/auth-google), create a Web application OAuth client in Google Cloud. Add the app origins and copy the callback URL shown by Supabase into authorized redirect URIs. It normally ends in /auth/v1/callback on your Supabase domain. Put the client ID and secret in the Supabase Google provider settings and enable it. Add test users if your Google app is in testing. For GitHub use the corresponding OAuth app credentials in the GitHub provider settings.
3. Refresh the sign-in dialog after a minute. GET /api/auth/options lists enabled providers. Test each with a real account. Email links use PKCE, so open them in the browser and profile that started the request. The [default email service](https://supabase.com/docs/guides/auth/auth-smtp) only sends to team addresses. Configure custom SMTP for public email links or disable email in Supabase if this is a dedicated project that does not need it. Krikbuzz password signup works independently.
