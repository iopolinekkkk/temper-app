ALTER TABLE temper.users
  DROP CONSTRAINT users_role_check,
  ADD CONSTRAINT users_role_check CHECK (role IN ('student','mentor','admin')),
  ADD CONSTRAINT users_identity_role UNIQUE (id,role),
  ADD COLUMN mentor_role text GENERATED ALWAYS AS
    (CASE WHEN mentor_id IS NOT NULL THEN 'mentor'::text END) STORED;

-- A concurrent assignment must never point at a demoted mentor.
ALTER TABLE temper.users ADD CONSTRAINT users_mentor_role
  FOREIGN KEY (mentor_id,mentor_role) REFERENCES temper.users(id,role);

CREATE INDEX sessions_user ON temper.sessions(user_id);
CREATE INDEX attempts_activity ON temper.attempts(created_at,user_id);
