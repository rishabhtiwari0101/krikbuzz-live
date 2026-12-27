# Krikbuzz Live architecture

[Live match](https://krikbuzz-live-production-79ce1eb2.up.railway.app) · [Run locally](README.md#run-locally) · [Deployment guide](DEPLOYMENT.md)

The production service runs one simulator for match `demo`. All fans see the same stream. Each pair of innings is a match cycle. The cycle changes after a result, while the delivery sequence keeps increasing.

## System diagram

```mermaid
flowchart TD
    B["React client on mobile or desktop"]
    SW["Service worker and saved scorecards"]
    A["Node.js primary on Railway"]
    S["Simulator every 2.5 seconds"]
    H["WebSocket hub and recent 250 balls"]
    J["SQLite delivery queue on persistent volume"]
    P[(Supabase PostgreSQL)]
    L["LLM providers"]
    W["Browser push services"]
    R["Optional Redis Pub/Sub"]
    T["Optional WebSocket relay"]

    B <-->|HTTPS API and static assets| A
    B <-->|Offline reads| SW
    A -->|Timer or admin advance| S
    S -->|One sequenced delivery| J
    J -->|After durable append| H
    J -->|Ordered transaction| P
    A <-->|Accounts, predictions, chat and history| P
    A -->|Chat and leaderboard events| H
    H -->|Replay and live events| B
    B -->|Cursor and visibility| H
    A <-->|Classification and highlights| L
    H <-->|Asynchronous commentary| L
    H -->|Wickets| W
    W --> SW
    H -.-> R
    R -.-> T
    T -.->|Relayed events| B
    T -.->|Proxy API requests| A
```

The diagram shows the hosted database path. With no `DATABASE_URL`, development uses PGlite in `.data` and commits directly before broadcast. The Redis path was exercised separately with two servers. Production uses a single primary.

## One delivery from generation to replay

1. [The simulator](shared/cricket.ts) applies an outcome to the previous match state. A wide or no-ball advances the sequence, adds an extra and locks the over. Only a legal ball increments the legal count. Run rate is total runs times six divided by legal balls, or zero before the first legal ball.
2. [The primary](server/app.ts) serializes simulator ticks and admin advances. [The journal](server/journal.ts) records the event and resulting state before the primary broadcasts the ball and the updated score. Neither the remote database round trip nor an LLM request is on this broadcast path.
3. The writer advances the PostgreSQL match only if the stored sequence is exactly one behind. The same SQL statement inserts the ball, archives an ended innings and settles predictions when due. A lost acknowledgement triggers a check against the recorded event before retry completion.
4. A factual line accompanies the initial ball. When AI supplies a validated replacement, a separate `commentary` event targets that sequence. The server updates the stored line when the delivery is synchronized.

### How a reconnecting fan catches up

Suppose the browser last confirmed 100 and the primary has reached 110. The browser opens `/ws?matchId=demo&since=100`. The primary registers a buffer before capturing 110 as the replay boundary. It sends 101 through 110 in order, reading older records from PostgreSQL and the tail from memory. Replay pages contain at most 250 balls. If 111 arrives during replay, the buffer holds it until 110 has been sent. The hub skips duplicate buffered balls and switches the socket to live delivery.

[The browser](client/live.ts) ignores duplicate balls and reconnects on gaps. The score snapshot and the ordered ball stream have separate roles. A snapshot refreshes the scorecard while ball messages establish continuity. Slow sockets can be closed and recover using the same cursor. The history browser uses `GET /api/matches/demo/history?before=N` for older pages. The required `/balls?since=N` endpoint still returns all later deliveries.

## Data model

[PostgreSQL schema](server/schema.sql) · [Connection and transaction handling](server/db.ts)

| Table | Key and relationships | Purpose |
| --- | --- | --- |
| `users` | ID, unique email | Fan or admin identity, display name and password hash or external account marker |
| `auth_sessions` | UUID, user ID, expiry | Revocable bearer sessions |
| `auth_identities` | Supabase subject, unique user ID | Verified email identity linked to one local user |
| `passkeys` | Credential ID, user ID | Public verification key and signature counter |
| `matches` | Match ID | Latest JSON state including cycle, innings, sequence and player totals |
| `balls` | Match and sequence | Event JSON, cycle, innings, over and optional replacement commentary |
| `innings` | Match, cycle and innings | Final scorecard for each completed innings |
| `summaries` | Same composite key referencing innings | Recap JSON with exactly three highlights |
| `predictions` | Unique user, match, cycle, innings and over | Bucket and points. Null points mean unsettled |
| `chat_messages` | ID, match and user ID | Accepted messages ordered by ID |
| `templates` | Delivery outcome | Reusable validated commentary lines |
| `push_subscriptions` | Browser endpoint, match ID | Subscription keys and refresh time for wicket alerts |

The leaderboard aggregates settled predictions by user and cycle. Ties are resolved by exact picks and then earliest prediction ID. The SQLite queue is separate from these tables. It holds unsynchronized deliveries on the primary's persistent disk.

## Concurrent requests and permissions

- [Authentication](server/auth.ts) hashes native passwords with bcrypt. Signup always creates a fan. Protected routes verify the signed bearer token, active session and current database role. Only an admin can advance the simulator manually.
- A prediction transaction locks the match row and checks the requested innings and over against the live window. A stale score, closed window or duplicate returns 409. The unique constraint handles concurrent submissions. A completed over gives 10 for the exact bucket, 3 for an adjacent bucket and 0 otherwise. An unfinished over earns zero.
- Chat permits five attempts per user in a rolling ten-second window. Moderation happens before insertion and broadcast. Abuse returns 422, throttling returns 429 and unavailable production moderation returns 503. Relay API requests go to the primary, which owns the limits.

## How AI stays grounded

[Questions](server/questions.ts) map to a validated metric and scope. The server calculates names and numbers from the current score, the relevant stored innings and the latest delivery. A cached classification is evaluated again against current data. Unsupported questions receive a refusal. The model cannot supply an arbitrary numeric answer to the formatter.

[Commentary and moderation](server/ai.ts) validate model output. [Viewer tracking](server/audience.ts) starts fresh commentary only for visible viewers. Returning fans share a catch-up of up to three recent deliveries. [Provider budgets](server/providers.ts) reserve capacity for chat, questions and recaps. The innings summary selects three indexed facts from server-computed candidates. See the [AI usage log](README.md#ai-usage-log) for verification and limitations.

## Trade-offs and failure modes

| Decision | Benefit | Cost or recovery |
| --- | --- | --- |
| One primary and one local queue | A single ordering authority and low broadcast latency | The local file lock cannot coordinate separate hosts. Stop and drain the old writer before moving. A prolonged database outage pauses simulation at 250 unsynced balls. |
| Full SQL history plus a small memory cache | Quick short reconnects and complete historical replay | Storage grows continuously. Long replays consume database and network capacity. Monitor space before the free-tier limit. |
| Viewer-aware AI with factual fallbacks | Protects free quotas and keeps the feed moving | Some lines are deterministic or reused. Model availability affects fresh commentary, moderation and recap selection. |
| Browser caching | Offline scorecard after an online visit | The saved score can become stale. Posting, predictions and Ask require connectivity. |
| One process for API and fan-out | Simple deployment and shared in-memory state | A single process has finite memory, bandwidth and event-loop capacity. Redis Pub/Sub does not retain missed events. |

## What breaks first at 100,000 fans?

The likely pressure points are outbound bandwidth, socket buffers and simultaneous replay queries. The measured public test covered 50 clients. It does not establish capacity for 100,000.

Keep one simulator writer and put multiple [Redis-backed relays](server/relay.ts) behind a load balancer. Use durable replay after a relay disconnect, cache common replay pages and enforce slow-client limits. If API workers also scale out, share rate limits and passkey challenge state. Isolate AI and notification workloads and measure fan-out latency, reconnect lag, memory, outbound traffic and database queue depth before raising capacity.
