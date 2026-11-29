CREATE SCHEMA IF NOT EXISTS chat;

CREATE TABLE chat.conversations (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX conversations_owner_updated_idx ON chat.conversations (owner_id, updated_at DESC);

CREATE TABLE chat.messages (
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES chat.conversations(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (conversation_id, request_id, role)
);

CREATE INDEX messages_conversation_created_idx ON chat.messages (conversation_id, created_at, id);
