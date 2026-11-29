CREATE TABLE IF NOT EXISTS app.demo_history (
  id uuid PRIMARY KEY,
  service text NOT NULL CHECK (service IN ('chat', 'ocr', 'stt')),
  title text NOT NULL,
  upstream_id text,
  status text NOT NULL,
  result text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS demo_history_service_updated_idx ON app.demo_history (service, updated_at DESC);
