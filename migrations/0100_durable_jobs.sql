CREATE SCHEMA IF NOT EXISTS app;

CREATE TABLE app.works (
  id uuid PRIMARY KEY,
  owner_id text,
  service text NOT NULL CHECK (service IN ('ocr', 'stt')),
  display_name text,
  original_object_key text,
  source_sha256 text,
  source_size bigint,
  content_type text,
  original_object_ready_at timestamptz,
  status text NOT NULL CHECK (status IN (
    'staging', 'queued', 'submitting', 'submission-unknown', 'running', 'capturing',
    'completed', 'partially-completed', 'failed', 'deleting', 'deleted'
  )),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  staging_lease_owner text,
  staging_lease_expires_at timestamptz,
  staging_fence bigint NOT NULL DEFAULT 0 CHECK (staging_fence >= 0),
  storage_cleanup_status text NOT NULL DEFAULT 'not-requested' CHECK (storage_cleanup_status IN (
    'not-requested', 'pending', 'unconfirmed', 'confirmed'
  )),
  upstream_cleanup_status text NOT NULL DEFAULT 'not-requested' CHECK (upstream_cleanup_status IN (
    'not-requested', 'pending', 'confirmed', 'unsupported', 'unknown', 'failed'
  )),
  cleanup_next_run_at timestamptz,
  cleanup_attempts integer NOT NULL DEFAULT 0 CHECK (cleanup_attempts >= 0),
  cleanup_lease_owner text,
  cleanup_lease_expires_at timestamptz,
  cleanup_fence bigint NOT NULL DEFAULT 0 CHECK (cleanup_fence >= 0),
  cleanup_error_code text,
  CHECK ((cleanup_lease_owner IS NULL) = (cleanup_lease_expires_at IS NULL)),
  CHECK ((staging_lease_owner IS NULL) = (staging_lease_expires_at IS NULL)),
  CHECK ((status = 'staging') = (staging_lease_owner IS NOT NULL)),
  CHECK ((status IN ('deleting', 'deleted')) = (deleted_at IS NOT NULL)),
  CHECK ((deleted_at IS NOT NULL) OR (
    owner_id IS NOT NULL AND display_name IS NOT NULL AND original_object_key IS NOT NULL
    AND source_sha256 IS NOT NULL AND source_sha256 ~ '^[a-f0-9]{64}$'
    AND source_size IS NOT NULL AND source_size > 0 AND content_type IS NOT NULL
  )),
  CHECK ((status <> 'deleted') OR (
    storage_cleanup_status = 'confirmed' AND owner_id IS NULL AND display_name IS NULL
    AND original_object_key IS NULL AND source_sha256 IS NULL AND source_size IS NULL AND content_type IS NULL
  )),
  CHECK ((storage_cleanup_status = 'not-requested') = (deleted_at IS NULL))
);

CREATE TABLE app.work_attempts (
  id uuid PRIMARY KEY,
  work_id uuid NOT NULL REFERENCES app.works(id) ON DELETE CASCADE,
  attempt_no integer NOT NULL CHECK (attempt_no > 0),
  state text NOT NULL CHECK (state IN (
    'queued', 'submitting', 'submission-unknown', 'running', 'capturing',
    'completed', 'partially-completed', 'failed'
  )),
  upstream_id text,
  upstream_expires_at timestamptz,
  next_run_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_owner text,
  lease_expires_at timestamptz,
  lease_generation bigint NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  failure_code text,
  result jsonb,
  result_object_keys jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(result_object_keys) = 'array'),
  upstream_cleanup_status text NOT NULL DEFAULT 'not-requested' CHECK (upstream_cleanup_status IN (
    'not-requested', 'pending', 'confirmed', 'unsupported', 'unknown', 'failed'
  )),
  upstream_cleanup_attempts integer NOT NULL DEFAULT 0 CHECK (upstream_cleanup_attempts >= 0),
  upstream_cleanup_error_code text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (work_id, attempt_no),
  CHECK ((lease_owner IS NULL) = (lease_expires_at IS NULL)),
  CHECK (state NOT IN ('running', 'capturing', 'completed', 'partially-completed') OR upstream_id IS NOT NULL),
  CHECK (state NOT IN ('completed', 'partially-completed') OR result IS NOT NULL OR upstream_cleanup_status <> 'not-requested')
);

CREATE INDEX works_owner_recent_idx ON app.works (owner_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX works_duplicate_lookup_idx ON app.works (owner_id, service, source_sha256) WHERE deleted_at IS NULL;
CREATE INDEX works_cleanup_due_idx ON app.works (cleanup_next_run_at, created_at)
  WHERE status = 'deleting';
CREATE INDEX works_staging_expiry_idx ON app.works (staging_lease_expires_at)
  WHERE status = 'staging';
CREATE INDEX work_attempts_due_idx ON app.work_attempts (next_run_at, created_at)
  WHERE state IN ('queued', 'running', 'capturing');
CREATE INDEX work_attempts_work_idx ON app.work_attempts (work_id, attempt_no DESC);
