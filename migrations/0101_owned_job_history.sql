CREATE INDEX works_owner_service_recent_idx
  ON app.works (owner_id, service, created_at DESC, id DESC)
  WHERE deleted_at IS NULL AND status <> 'staging';
