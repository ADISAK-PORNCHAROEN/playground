CREATE TABLE app.stt_edits (
  attempt_id uuid PRIMARY KEY REFERENCES app.work_attempts(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  texts jsonb NOT NULL CHECK (jsonb_typeof(texts) = 'array')
);
