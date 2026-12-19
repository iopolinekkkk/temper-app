CREATE TABLE temper.cafes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (name ~ '[^[:space:]]' AND length(name)<=120),
  address text NOT NULL CHECK (address ~ '[^[:space:]]' AND length(address)<=240)
);
CREATE UNIQUE INDEX cafes_identity ON temper.cafes (
  lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g'))),
  lower(btrim(regexp_replace(address,'[[:space:]]+',' ','g')))
);

-- A non-null scope also enforces equality when both employees are unassigned.
ALTER TABLE temper.users
  ADD COLUMN cafe_id uuid REFERENCES temper.cafes,
  ADD COLUMN cafe_scope text GENERATED ALWAYS AS (coalesce(cafe_id::text,'')) STORED,
  ADD UNIQUE (id,cafe_scope);
ALTER TABLE temper.users ADD CONSTRAINT same_cafe
  FOREIGN KEY (mentor_id,cafe_scope) REFERENCES temper.users(id,cafe_scope);
CREATE INDEX staff_cafe ON temper.users(cafe_id,role);

-- Keep a historical UUID even after a mentor's personal data is deleted.
ALTER TABLE temper.attempts
  ADD COLUMN cafe_id uuid REFERENCES temper.cafes,
  ADD COLUMN mentor_id uuid,
  ADD COLUMN was_student boolean;
CREATE INDEX cafe_scores ON temper.attempts(cafe_id,category) WHERE NOT used_hint;

CREATE FUNCTION temper.snapshot_assignment() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  SELECT cafe_id, mentor_id, role='student'
    INTO STRICT NEW.cafe_id, NEW.mentor_id, NEW.was_student
    FROM temper.users WHERE id=NEW.user_id FOR SHARE;
  RETURN NEW;
END $$;
CREATE TRIGGER snapshot_assignment BEFORE INSERT ON temper.attempts
  FOR EACH ROW EXECUTE FUNCTION temper.snapshot_assignment();
