# Krikbuzz Live

[Live match](https://krikbuzz-live-production-79ce1eb2.up.railway.app) | [Health](https://krikbuzz-live-production-79ce1eb2.up.railway.app/api/health)

Railway runs the primary simulator. For local development, use a separate database or an isolated checkout without the production .env. Two simulators must never share the same match database.

India vs Australia, simulated T20. One Node process hosts the web app, JSON API, WebSocket room and a delivery every 2.5 seconds. The teams and match are fictional.

See [Sign-in and free deployment](DEPLOYMENT.md) for passkeys, Supabase providers, Railway setup and handover checks.

## Run locally

Use Node 24 and npm. From the project root run

```sh
npm ci
npm run build
npm start
```

Open http://localhost:3000. In Windows PowerShell use npm.cmd if your execution policy blocks npm.ps1. For hot reload run `npm run dev:api` and `npm run dev` in separate terminals. Only run one backend per data directory.

No local database credentials are needed. Development uses PGlite (embedded PostgreSQL) in .data unless DATABASE_URL is set. The SQL schema and queries are shared with hosted PostgreSQL through node-postgres. Copy .env.example to .env to customize. Set a long, random JWT_SECRET to keep sessions valid after restart. Otherwise development uses a temporary secret. Set ADMIN_EMAIL and ADMIN_PASSWORD before first launch for the admin role. Never commit secrets or use the test accounts outside tests.

## Deploy on the free plans

For a background local demo use `npm run local`. Run `npm run handoff` to stop that demo and check pending writes before deploying. Run only one simulator against a database. Stop the local backend before launching the cloud service. The frontend needs no separate deployment. For direct deployment without GitHub, sign in with `npx @railway/cli login`, link the project with `npx @railway/cli link`, set the service variables in Railway, then run `npx @railway/cli up`. Check the selected workspace and free plan before publishing. The .railwayignore file excludes private settings and local data.

For the Supabase session pooler, use port 5432 with `?sslmode=verify-full&sslrootcert=server/supabase-ca.crt` in DATABASE_URL. The included public certificate is the [Supabase Root 2021 CA](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt). Keep the working directory at the repository root. Quote passwords in .env if they contain a hash sign. In Railway, set raw values without dotenv quotes. Use a new random JWT_SECRET for production.

The Cloudflare Workers AI adapter defaults to `@cf/google/gemma-4-26b-a4b-it`. Use this model for AI_MODEL or leave the variable unset. FRESH_COMMENTARY=auto requests fresh commentary only while at least one fan is watching. A hidden browser tab keeps receiving scores without counting as a viewer. WebSocket clients count as visible unless they connect with hidden=1 or send hidden. Send visible to resume. After 500 ms of viewer presence, the server fills up to three recent lines in the latest innings, newest first. New balls are processed independently. Each delivery gets at most one attempt per process. Set false to prefer cached templates while watched. No mode starts new commentary requests while idle. Existing requests can finish. Innings summaries run separately.

1. Create a Supabase Free project. Keep the database password private. Use its direct PostgreSQL connection URI with TLS, URL-encoding password characters. Direct connectivity may require IPv6. For IPv4 use a session connection supporting session-level SET search_path. The app checks the effective schema and refuses to create its tables in public. The database user needs permission to create the krikbuzz schema and tables. Keep that schema outside Supabase's Data API.
2. Create a Cloudflare Workers AI token with inference permissions. Use the account ID and token only in the backend environment. Leave billing on the free plan.
3. Connect this repository to one Railway service on the free plan. Use Node 24 and one replica. Configure the build, start and health check in service settings as described in [DEPLOYMENT.md](DEPLOYMENT.md). Set NODE_ENV=production, DATABASE_URL, JWT_SECRET (at least 32 random characters), ADMIN_EMAIL, ADMIN_PASSWORD, CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN. Let Railway supply PORT. Verify outbound connectivity during the trial. Keep provider spending caps in place during evaluation.
4. Generate the Railway domain. Check /api/health, then /api/matches/demo twice three seconds apart. Confirm state.seq increases, ai is true, chat accepts a safe message and rejects abuse, and commentary updates. Run `npm run load -- https://YOUR-DOMAIN` against your own instance.
5. Monitor the account usage dashboards, database size and application logs. Keep paid upgrades disabled. Resource exhaustion, sleeping and quota limits can interrupt this demo. At 34,560 balls per day, storage will eventually fill. No history is automatically deleted. Export before reaching the limit. Never claim continuous hosting from a capped free tier.
6. If Railway cannot reach the external services, Render Free can run the same build and start commands. Its idle suspension will interrupt the simulator. For an attended local demo use an approved temporary tunnel only with production auth, moderation and database settings.

### AI backup configuration

Only API credentials belong in the backend environment. Keep .env out of Git, the frontend and screenshots. Restart the primary after editing .env. Set the same secrets on the hosting service before deployment. A relay needs no provider credentials.

| Service | Variables | Purpose |
| --- | --- | --- |
| Cloudflare | CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN | Primary |
| [Groq](https://console.groq.com/keys) | GROQ_API_KEY | First independent backup |
| [Gemini](https://aistudio.google.com/apikey) | GEMINI_API_KEY | Second independent backup |
| [OpenRouter](https://openrouter.ai/settings/keys) | OPENROUTER_API_KEY | Last backup, restricted to openrouter/free |
| Optional Cloudflare standby | CLOUDFLARE_BACKUP_ACCOUNT_ID and CLOUDFLARE_BACKUP_API_TOKEN | A separately authorized account for an outage or failed authentication. Quota responses skip it. |

Use free-tier accounts with billing disabled. A configured provider may receive untrusted fan chat for moderation, questions, delivery templates and public match facts. OpenRouter can route to different models. Enable only providers you trust with that data. Never use a personal login password as a provider key.

- Run `npm run ai:check` to send one small synthetic request per configured credential. The checker prints names and results only. It does not check your remaining provider credits.
- Admin-only `GET /api/admin/ai/status` takes a Bearer token. It reports process-local usage estimates, cooldowns and the last successful provider. Check provider dashboards for actual usage. Values reset on restart or at UTC midnight.
- Local daily budget shares reserve 40% for commentary, 30% for moderation, 25% for questions and 5% for recaps. Cloudflare uses an estimate in neurons. Backup request ceilings are local settings in .env.example, not promises of free capacity. A zero ceiling disables that provider's requests.
- When provider limits are reached, commentary uses previously validated templates or a factual fallback. Cached classifications always render the latest score. Repeated commentary uses validated templates. A quota response honors Retry-After or pauses for five minutes. Errors trigger bounded retries on configured independent providers. Safety refusals and explicit moderation blocks are final. If all providers fail, the scoreboard keeps running, statistical answers and highlights remain available, and chat returns 503 when it cannot be moderated.

### Keeping the simulator reliable

For hosted deployments, mount a persistent volume at the project's .pending directory (typically /app/.pending). Without persistent storage a replacement container can lose deliveries that have not yet reached PostgreSQL. The queue is scoped to the configured database host, user and database name. Run only one writer. Wait for the queue to drain before switching machines. If the connection fails, chat and authentication can be unavailable, prediction submissions can return a retryable 409, and standings can lag. The simulator pauses at 250 unsynced balls to preserve ordered replay. Restart with the same storage to recover.

## Contract

Health, auth, matches and the stream

| Method | Path | Behavior |
| --- | --- | --- |
| GET | /api/health | status ok |
| POST | /api/auth/signup | email, password (6–72 bytes with at least 6 characters), name → token and user |
| POST | /api/auth/login | email, password → token and user |
| GET | /api/matches | matches array in the matches property |
| GET | /api/matches/demo | state, recent balls, AI configuration flag, server timestamp |
| WS | /ws?matchId=demo&since=42 | Replays seq > 42 before joining live traffic |

Under /api/matches/demo the following routes are available. Send JSON and use Authorization Bearer with the token for protected actions.

| Method | Suffix | Behavior |
| --- | --- | --- |
| GET | /balls?since=42 | Ascending exclusive replay in balls |
| POST | /predictions | Authenticated, innings and over (one-based), bucket 0-5, 6-10 or 11+ |
| GET | /predictions/me | Signed-in user's picks for the current cycle |
| GET | /history?before=seq | up to 30 deliveries strictly before seq |
| GET | /leaderboard?cycle=N | omit cycle for live standings, supply a past cycle for final rankings |
| GET | /leaderboard | leaderboard by total, exact hits and first entry |
| POST | /chat | Authenticated text up to 300 characters, 5 attempts per 10 seconds |
| GET | /chat | Latest 50 messages |
| POST | /ask | question → answer from the current innings |
| POST | /simulate | Admin only, advance one delivery |

Socket messages use type ball, state, commentary, chat or leaderboard. Use only ball to advance the delivery cursor. A confirmed state snapshot drives the scoreboard. A ball carries seq, innings, over, ball, batter, bowler, runs, outcome, isLegal, isWicket and score. The one-based over and ball describe the attempted delivery. Displayed overs reflect only completed legal balls.

## Walkthrough

- **Replay.** With a remote database, each delivery is committed to a local SQLite queue before broadcast. A single writer advances the Supabase score by one sequence, inserts the ball and settles predictions atomically. The newest 250 deliveries are available from memory while older sequences come from PostgreSQL. With embedded PostgreSQL, broadcast follows the database commit. Joining sockets buffer new traffic before reading the committed high-water mark. Replay pages up to that mark, discard buffered duplicate balls, drain the rest, then follow live traffic. Reconnect from the last confirmed snapshot. Sequence numbers never reset. The UI shows 12 recent deliveries and pages back through history in groups of 30. REST retains full history.
- **Scoring.** Wides and no-balls add one extra and lock the over without advancing its legal count. The simplified simulator excludes byes, run-outs, no-ball bat runs and free hits. Ten wickets, 120 legal balls or a completed chase end an innings. Predictions use the same row lock, a unique constraint and transactional settlement. An unfinished over earns zero. Live standings reset with each two-innings cycle. Previous match standings remain available from the leaderboard.
- **AI.** Only constrained intents can reach the statistical formatter. All numbers and names come from stored state. Unsupported questions are refused. Commentary runs after broadcast with a factual placeholder, validated template reuse and bounded concurrency. Free-tier estimates are process-local and reset on restart. The provider's free cap is authoritative. No model credentials means deterministic commentary, rule-based questions and a development-only word filter. Production chat fails closed with 503 on moderation outage. Abuse gives 422 and throttling gives 429.
- **Offline.** The production service worker stores the public shell. Local storage keeps the latest public snapshot. Tokens stay in session storage. No private API responses are cached. Open once online before testing offline refresh.
- **100,000 fans.** Socket buffers, bandwidth, serialization and reconnect queries are pressure points. Keep a single elected simulator writer, add more Redis-backed WebSocket relays, use durable SQL replay after missed messages, share rate-limit state, cache recent balls and isolate AI workers. Do not run multiple replicas of the current single-process simulator.

## Bonus features and evaluator checks

The demo remains live and simulated. Scorecard shows the current innings and the last six completed innings. Each finished innings has a result or target and three highlights. Workers AI chooses three facts by index. The server renders all names, scores, rates and outcomes from the stored innings. If the model times out or returns invalid indices, a deterministic recap appears instead.

The exact public Q&A interface works without a token and returns a single answer string. Both typed questions and the voice control use it.

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/matches/demo/ask -ContentType application/json -Body '{"question":"Who is the top scorer?"}'
```

| Additional route under /api/matches/demo | Purpose |
| --- | --- |
| GET /innings | Most recent six archived batting and bowling scorecards and recaps |
| GET /summary | Latest summary and highlights, or null summary and empty list before the first innings ends |
| GET /push/key | Public Web Push application key only |
| POST /push | Save a browser subscription with endpoint and keys |
| DELETE /push | Remove a subscription by endpoint |

### Browser features

- Generate deployment keys once with `npm run push:keys` in a private checkout. Keep VAPID_PRIVATE_KEY server-side and deploy the corresponding VAPID_PUBLIC_KEY. Configure VAPID_SUBJECT as an HTTPS contact page or mailto address. Keep the same keys across releases. Wicket alerts are opt-in and require notification permission and a secure origin. A subscription refreshes on app visits. Inactive subscriptions stop receiving alerts after 30 days and the server removes expired endpoints on HTTP 404/410.
- Use Ask the match to dictate questions on browsers with SpeechRecognition, or type the same question. The browser handles voice processing. Use Read aloud to hear the answer. Microphone access is requested only after clicking Ask by voice.
- Build and serve once online. The service worker caches the app shell and the browser stores public scores and six recent innings. Test an offline reload and then reconnect. Sign-in, posting, predictions and Q&A need a network connection.
- Toggle night mode, share the score or filter the commentary for boundaries and wickets. The desktop sidebar plots recent runs per over.

### Optional Redis scale-out

Run the primary normally with REDIS_URL set and PRIMARY_URL unset. Start a second Node process with the same REDIS_URL, a separate PORT, and PRIMARY_URL set to the primary origin. Use a private Redis instance dedicated to this app, TLS for remote connections, and the same frontend build on both servers. The relay forwards API calls, buffers pub/sub messages while replaying missed balls and never seeds users, runs the simulator or sends duplicate push alerts. Keep only one primary. If the subscriber loses Redis, its clients reconnect to replay. Without Redis the original single-server mode remains available.

Test with a separate disposable Redis database by setting TEST_REDIS_URL and running `npm run test:relay`. Do not set TEST_REDIS_URL on a deployed instance. Tests use isolated match data. For code rollback, the tag `before-bonuses` points to the verified pre-feature commit. Restore dependencies with `npm ci` and rebuild when switching versions. Database additions are additive.

## Checks

```sh
npm test
npm run build
npm start
# In a second terminal against a local development instance
npm run load
node tests/browser.mjs
```

Vitest uses isolated in-memory PostgreSQL and mocked AI. The load script verifies 32 deliveries on 50 clients, disconnecting ten for about eight seconds. It estimates clock offset from HTTP samples and reports live latency separately from replay. Local initial run recorded 1,570 live and 30 replayed deliveries, p95 129.5 ms and max 161.5 ms. This is not a public deployment measurement.

The archive browser check (`npm run test:archive`) runs an isolated two-match fixture and requires a production build and Chrome. The concurrency suite uses 50 local fan accounts and isolated storage. It does not consume provider quotas. The Redis test splits 50 clients between the primary and relay and checks a reconnect.

The browser smoke test needs installed Chrome and creates a local fan and chat message. It records desktop and mobile screenshots under .browser and tests an offline reload. Use the built frontend for this check.
