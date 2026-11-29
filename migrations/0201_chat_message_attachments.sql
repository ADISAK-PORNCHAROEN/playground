CREATE TABLE chat.message_attachments (
  message_id uuid PRIMARY KEY REFERENCES chat.messages(id) ON DELETE CASCADE,
  filename text NOT NULL CHECK (length(filename) BETWEEN 1 AND 180),
  media_type text NOT NULL CHECK (media_type IN ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 20971520),
  object_key text NOT NULL UNIQUE CHECK (object_key LIKE 'chat/%'),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

UPDATE chat.messages
SET content = regexp_replace(content, E'\\n\\nAttached document: [^\\r\\n]*$', '')
WHERE role = 'user'
  AND content ~ E'\\n\\nAttached document: [^\\r\\n]*$';
