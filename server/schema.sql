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
