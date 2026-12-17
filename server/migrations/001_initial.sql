CREATE TABLE temper.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  login text NOT NULL CHECK (login = btrim(login) AND login !~ '^[[:space:]]|[[:space:]]$' AND login <> ''),
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('student','mentor')),
  name text,
  surname text,
  mentor_id uuid REFERENCES temper.users,
  CHECK (mentor_id IS NULL OR (role='student' AND mentor_id <> id))
);
CREATE UNIQUE INDEX users_login ON temper.users (lower(btrim(login)));
CREATE INDEX students ON temper.users (mentor_id) WHERE role='student';

CREATE TABLE temper.sessions (
  digest text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES temper.users,
  expires_at timestamptz NOT NULL
);
CREATE INDEX session_expiry ON temper.sessions(expires_at);

CREATE TABLE temper.invites (
  digest text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('student','mentor')),
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz
);

CREATE TABLE temper.attempts (
  user_id uuid NOT NULL REFERENCES temper.users,
  id uuid NOT NULL,
  recipe text NOT NULL,
  category text NOT NULL,
  ingredients text[] NOT NULL,
  used_hint boolean NOT NULL,
  correct boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,id)
);
CREATE TABLE temper.attempt_errors (
  user_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  code text NOT NULL,
  label text NOT NULL,
  actual integer,
  expected integer,
  PRIMARY KEY (user_id,attempt_id,code),
  FOREIGN KEY (user_id,attempt_id) REFERENCES temper.attempts
);
