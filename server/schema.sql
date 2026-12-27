CREATE TABLE IF NOT EXISTS users (
 id serial PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL,
 hash text NOT NULL, role text NOT NULL CHECK(role IN ('admin','fan'))
);
CREATE TABLE IF NOT EXISTS matches(id text PRIMARY KEY,state jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS innings(match text,cycle int,innings int,state jsonb NOT NULL,PRIMARY KEY(match,cycle,innings));
CREATE TABLE IF NOT EXISTS balls(
 match text, seq int, cycle int, innings int, over_no int, event jsonb NOT NULL, commentary text,
 PRIMARY KEY(match,seq)
);
CREATE TABLE IF NOT EXISTS predictions(
 id serial PRIMARY KEY, uid int REFERENCES users, match text, cycle int, innings int, over_no int,
 bucket text NOT NULL CHECK(bucket IN ('0-5','6-10','11+')), points int,
 UNIQUE(uid,match,cycle,innings,over_no)
);
CREATE INDEX IF NOT EXISTS competition ON predictions(match,cycle,innings,over_no);
CREATE TABLE IF NOT EXISTS chat_messages(id serial PRIMARY KEY,match text,uid int REFERENCES users,body text NOT NULL,created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS recent ON chat_messages(match,id);
CREATE TABLE IF NOT EXISTS templates(outcome text PRIMARY KEY, lines jsonb NOT NULL);

CREATE TABLE IF NOT EXISTS push_subscriptions(
 endpoint text PRIMARY KEY, match text NOT NULL REFERENCES matches(id),
 keys jsonb NOT NULL, refreshed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS active_push ON push_subscriptions(match,refreshed_at);
CREATE TABLE IF NOT EXISTS summaries(
 match text NOT NULL, cycle int NOT NULL, innings int NOT NULL,
 recap jsonb NOT NULL CHECK(jsonb_array_length(recap->'highlights')=3),
 PRIMARY KEY(match,cycle,innings),
 FOREIGN KEY(match,cycle,innings) REFERENCES innings(match,cycle,innings)
);
CREATE INDEX IF NOT EXISTS delivery_over ON balls(match,cycle,innings,over_no,seq);
CREATE INDEX IF NOT EXISTS fan_picks ON predictions(uid,match,cycle,id DESC);
CREATE INDEX IF NOT EXISTS ranked_picks ON predictions(match,cycle,uid) WHERE points IS NOT NULL;

CREATE TABLE IF NOT EXISTS auth_sessions(
 id uuid PRIMARY KEY,uid int NOT NULL REFERENCES users ON DELETE CASCADE,expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_by_user ON auth_sessions(uid);
CREATE INDEX IF NOT EXISTS expired_sessions ON auth_sessions(expires);
CREATE TABLE IF NOT EXISTS auth_identities(
 subject uuid PRIMARY KEY, uid int NOT NULL UNIQUE REFERENCES users ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS passkeys(
 id text PRIMARY KEY, uid int NOT NULL REFERENCES users ON DELETE CASCADE,
 key_data text NOT NULL, sign_count bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_passkeys ON passkeys(uid);
