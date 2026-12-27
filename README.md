# Krikbuzz Live

[Live match](https://krikbuzz-live-production-79ce1eb2.up.railway.app) | [Health](https://krikbuzz-live-production-79ce1eb2.up.railway.app/api/health)

Railway runs the primary simulator. For local development, use a separate database or an isolated checkout without the production .env. Two simulators must never share the same match database.

India vs Australia, simulated T20. One Node process hosts the web app, JSON API, WebSocket room and a delivery every 2.5 seconds. The players and match outcomes are simulated.

[Architecture and data model](ARCHITECTURE.md) | [Environment template](.env.example) | [Test logins](#test-logins) | [Feature status](#feature-status) | [AI usage log](#ai-usage-log) | [Deployment](DEPLOYMENT.md)

## Feature status

The public Railway deployment was checked on December 27, 2026. Open the [match](https://krikbuzz-live-production-79ce1eb2.up.railway.app) in a private browser window to watch without signing in.

| Requirement | Status | How to verify |
| --- | --- | --- |
| M1 Authentication and roles | Implemented | Create a fan, sign out and sign back in. The contract tests check that a fan cannot simulate a ball. |
| M2 Live feed | Live | Match `demo` loops every two innings. Check the scorecard, legal balls, run rate and older delivery pages. |
| M3 Realtime and replay | Public test passed | 50 clients received 1,570 live and 30 replayed deliveries. Estimated p95 was 215.5 ms and maximum live latency was 324.5 ms. |
| M4 Predictions | Implemented and tested | Pick the upcoming over, then check points in Rankings. Previous cycles retain their standings. |
| M5 Fan chat | Implemented | Sign in to post. Contract tests cover abuse rejection and the five-attempt limit per ten seconds. |
| M6 Commentary and Ask | Live with fallbacks | Ask "Top scorer by match currently". The scoreboard continues when model calls fail. Fresh commentary depends on viewers and quota. |
| M7 Mobile experience | Browser checked | Mobile Chrome displayed the live match, loaded the saved scorecard offline and reconnected. Keyboard focus and live score announcements are implemented. |
| G1 Redis fan-out | Verified locally | 50 sockets across the primary and relay, plus a reconnect. The hosted demo runs a single primary. |
| G2 Innings summary | Implemented and tested | Finished innings have three stored highlights. AI selects facts when available. |
| Bonus: offline PWA | Verified on public site | Visit online, disconnect, reload and open Scorecard. |
| Bonus: wicket alerts | Implemented | Public key endpoint and mocked push delivery checked. Actual notification delivery requires device permission and remains unverified. |
| Bonus: voice Ask | Implemented | A simulated speech result reached the Ask API. Real speech recognition requires a compatible browser and microphone permission. |

The [load script](tests/load.ts) checks 32 deliveries per client and disconnects ten clients for about eight seconds. All 1,600 expected deliveries arrived in order during the public run. Clock uncertainty was approximately 62.5 ms. This is a measurement from one run.

## Run locally

Use Node 24 and npm. From the project root run

```sh
npm ci
npm run build
npm start
```

Open http://localhost:3000. In Windows PowerShell use npm.cmd if your execution policy blocks npm.ps1. For hot reload run `npm run dev:api` and `npm run dev` in separate terminals. Only run one backend per data directory.

No local database credentials are needed. Development uses PGlite (embedded PostgreSQL) in .data unless DATABASE_URL is set. The SQL schema and queries are shared with hosted PostgreSQL through node-postgres. Copy .env.example to .env to customize. Set a long, random JWT_SECRET to keep sessions valid after restart. Otherwise development uses a temporary secret. Set ADMIN_EMAIL and ADMIN_PASSWORD before first launch for the admin role. Never commit secrets or use the test accounts outside tests.

### Environment setup

A clean clone runs without an environment file. To customize it, copy [`.env.example`](.env.example) to `.env` before starting. Use `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` on macOS or Linux only if you do not already have a local file. Leave `DATABASE_URL` empty for a private local demo. Keep `NODE_ENV=development`. The app initializes tables at startup. The [deployment guide](DEPLOYMENT.md) covers hosted PostgreSQL, push keys and production secrets.

## Test logins

**Public demo.** Watching, replay, Rankings and Ask are public. To test chat and predictions, choose **Sign in > New here? Create account**, enter a display name, an email you control and a unique password, then sign back in with that account. There is no shared public admin login.

**Local manual testing.** In a fresh development checkout, create a fan through the signup form. For an admin, set `ADMIN_EMAIL` to `admin@example.org` and `ADMIN_PASSWORD` to a private password of at least eight characters in the local `.env`. Start the server and sign in with those values. Use separate fan and admin emails. Keep these accounts isolated from the hosted database.

**Automated test logins.** These disposable fixtures exist only during [the contract suite](tests/contract.test.ts). Run `npm test` to exercise them. They do not grant access to the public site or a normal local server.

| Role | Test email | Fixture password | Creation |
| --- | --- | --- | --- |
| Fan | `fan@example.com` | `password` | Signed up by the contract test |
| Admin | `admin@example.org` | `password` | Seeded by `createApp(true)` in memory |

## AI usage log

### Development and verification

OpenAI Codex assisted with implementation, debugging, tests, deployment and documentation. This log summarizes work recorded in Git on December 27, 2026. The entries link to the relevant changes.

| Work | What changed | Verification or limitation |
| --- | --- | --- |
| [Core match engine and API](https://github.com/rishabhtiwari0101/krikbuzz-live/commit/a338aaf) | Built the simulated T20, persistence, fan-out and prediction settlement | Contract and unit tests cover extras, sequence continuity, duplicate picks, roles and scoring. |
| [Provider fallback](https://github.com/rishabhtiwari0101/krikbuzz-live/commit/e935f49) | Added provider budgets, cooldowns and response validation | Mocked responses cover quotas, outages, blocked content and invalid output. |
| [Ask interpretation](https://github.com/rishabhtiwari0101/krikbuzz-live/commit/2093265) | Extended natural-language requests and match-wide batting comparisons | The public Ask endpoint answered the top-scorer example using the running match. |
| [Concurrency and history](https://github.com/rishabhtiwari0101/krikbuzz-live/commit/13f35cb) | Added delivery pages and archived standings, tested simultaneous fan activity | Isolated tests used 50 fans. Moderation burst tests used a simulated provider. |
| [Viewer-aware commentary](https://github.com/rishabhtiwari0101/krikbuzz-live/commit/3fa5658) | Added visibility tracking, shared catch-up and a last-viewer disconnect check | The simulator advanced while idle without increasing commentary usage. Redis presence changes were tested locally. |
| [Deployment checks](https://github.com/rishabhtiwari0101/krikbuzz-live/commit/069f47a) | Published the app and recorded the public load test | Live diagnostics showed successful Cloudflare and Groq calls. Gemini reported a temporary outage during that check. |

### Runtime AI

Example from the deployed API on December 27, 2026. The question `Top scorer by match currently` returned `V. Joshi leads the match with 43 runs from 23 balls.` This was the observed score at that moment. Repeating the question reads the latest match state.

| Feature | Input and model task | What the server controls |
| --- | --- | --- |
| Commentary | Rewrite one delivery outcome with batter and bowler placeholders | Validate the wording, substitute player names and broadcast asynchronously. Idle balls get factual lines. |
| Ask the match | Classify the question by supported statistic and scope | Calculate the answer from match state and stored innings. Refuse unsupported questions. |
| Chat | Classify submitted text as ALLOW or BLOCK after a local abuse check | Reject abuse with 422 and return 503 in production when no safe decision is available. |
| Recap | Select three fact indices from computed innings statistics | Render only stored facts and use a deterministic selection if the output is invalid. |

[Provider configuration](server/providers.ts) defines the model defaults. See [AI backup configuration](#ai-backup-configuration) for optional keys, quota shares and the admin usage endpoint. The usage counters are estimates for the current process. They reset at UTC midnight or restart.

## Deploy on the free plans

For a background local demo use `npm run local`. Run `npm run handoff` to stop that demo and check pending writes before deploying. Run only one simulator against a database. Stop the local backend before launching the cloud service. The frontend needs no separate deployment. For direct deployment without GitHub, sign in with `npx @railway/cli login`, link the project with `npx @railway/cli link`, set the service variables in Railway, then run `npx @railway/cli up`. Check the selected workspace and free plan before publishing. The .railwayignore file excludes private settings and local data.

For the Supabase session pooler, use port 5432 with `?sslmode=verify-full&sslrootcert=server/supabase-ca.crt` in DATABASE_URL. The included public certificate is the [Supabase Root 2021 CA](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt). Keep the working directory at the repository root. Quote passwords in .env if they contain a hash sign. In Railway, set raw values without dotenv quotes. Use a new random JWT_SECRET for production.

The Cloudflare Workers AI adapter defaults to `@cf/google/gemma-4-26b-a4b-it`. Use this model for AI_MODEL or leave the variable unset. FRESH_COMMENTARY=auto requests fresh commentary only while at least one fan is watching. A hidden browser tab keeps receiving scores without counting as a viewer. WebSocket clients count as visible unless they connect with hidden=1 or send hidden. Send visible to resume. After 500 ms of viewer presence, the server fills up to three recent lines in the latest innings, newest first. New balls are processed independently. Each delivery gets at most one attempt per process. Set false to prefer cached templates while watched. No mode starts new commentary requests while idle. Existing requests can finish. Innings summaries run separately.

1. Create a Supabase Free project. Keep the database password private. Use its direct PostgreSQL connection URI with TLS, URL-encoding password characters. Direct connectivity may require IPv6. For IPv4 use a session connection supporting session-level SET search_path. The app checks the effective schema and refuses to create its tables in public. The database user needs permission to create the krikbuzz schema and tables. Keep that schema outside Supabase's Data API.
2. Create a Cloudflare Workers AI token with inference permissions. Use the account ID and token only in the backend environment. Leave billing on the free plan.
3. Connect this repository to one Railway service on the free plan. Use Node 24 and one replica. Configure the build, start and health check in service settings as described in [DEPLOYMENT.md](DEPLOYMENT.md). Set NODE_ENV=production, DATABASE_URL, JWT_SECRET (at least 32 random characters), ADMIN_EMAIL, ADMIN_PASSWORD, CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN. Let Railway supply PORT. Verify outbound connectivity during the trial. Keep provider spending caps in place during evaluation.
4. Generate the Railway domain. Check /api/health, then /api/matches/demo twice three seconds apart. Confirm state.seq increases, ai is true, chat accepts a safe message and rejects abuse, and commentary updates. Run `npm run load -- https://YOUR-DOMAIN` against your own instance.
5. Monitor the account usage dashboards, database size and application logs. Keep paid upgrades disabled. Resource exhaustion, sleeping and quota limits can interrupt this demo. At 34,560 balls per day, storage will eventually fill. No history is automatically deleted. Export before reaching the limit.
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
| POST | /ask | question → answer from the current match |
| POST | /simulate | Admin only, advance one delivery |

Socket messages use type ball, state, commentary, summary, chat or leaderboard. Use only ball to advance the delivery cursor. A confirmed state snapshot drives the scoreboard. A ball carries seq, innings, over, ball, batter, bowler, runs, outcome, isLegal, isWicket and score. The one-based over and ball describe the attempted delivery. Displayed overs reflect only completed legal balls.

## Walkthrough

- **Replay.** With a remote database, each delivery is committed to a local SQLite queue before broadcast. A single writer advances the Supabase score by one sequence, inserts the ball and settles predictions atomically. The newest 250 deliveries are available from memory while older sequences come from PostgreSQL. With embedded PostgreSQL, broadcast follows the database commit. Joining sockets buffer new traffic before reading the committed high-water mark. Replay pages up to that mark, discard buffered duplicate balls, drain the rest, then follow live traffic. Reconnect from the last confirmed snapshot. Sequence numbers never reset. The UI shows 12 recent deliveries and pages back through history in groups of 30. REST retains full history.
- **Scoring.** Wides and no-balls add one extra and lock the over without advancing its legal count. The simplified simulator excludes byes, run-outs, no-ball bat runs and free hits. Ten wickets, 120 legal balls or a completed chase end an innings. Predictions use the same row lock, a unique constraint and transactional settlement. An unfinished over earns zero. Live standings reset with each two-innings cycle. Previous match standings remain available from the leaderboard.
- **AI.** Only constrained intents can reach the statistical formatter. All numbers and names come from stored state. Unsupported questions are refused. Commentary runs after broadcast with a factual placeholder, validated template reuse and bounded concurrency. Free-tier estimates are process-local and reset on restart. The provider's free cap is authoritative. No model credentials means deterministic commentary, rule-based questions and a development-only word filter. Production chat fails closed with 503 on moderation outage. Abuse gives 422 and throttling gives 429.
- **Offline.** The production service worker stores the public shell. Local storage keeps the latest public snapshot. Tokens stay in session storage. No private API responses are cached. Open once online before testing offline refresh.
- **100,000 fans.** Socket buffers, bandwidth, serialization and reconnect queries are pressure points. Keep a single elected simulator writer, add more Redis-backed WebSocket relays, use durable SQL replay after missed messages, share rate-limit state, cache recent balls and isolate AI workers. Do not run multiple replicas of the current single-process simulator.

## Bonus features and evaluator checks

The demo remains live and simulated. Scorecard shows the current innings and the last six completed innings. Each finished innings has a result or target and three highlights. The configured model selects three facts by index. The server renders all names, scores, rates and outcomes from the stored innings. If the model times out or returns invalid indices, a deterministic recap appears instead.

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

Vitest uses isolated in-memory PostgreSQL and mocked AI. The load script verifies 32 deliveries on 50 clients, disconnecting ten for about eight seconds. It estimates clock offset from HTTP samples and reports live latency separately from replay. An earlier local run recorded 1,570 live and 30 replayed deliveries, p95 129.5 ms and max 161.5 ms. The public measurement is listed under [Feature status](#feature-status).

The archive browser check (`npm run test:archive`) runs an isolated two-match fixture and requires a production build and Chrome. The concurrency suite uses 50 local fan accounts and isolated storage. It does not consume provider quotas. The Redis test splits 50 clients between the primary and relay and checks a reconnect.

The browser smoke test needs installed Chrome and creates a local fan and chat message. It records desktop and mobile screenshots under .browser and tests an offline reload. Use the built frontend for this check.
