import { createHash, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { apiFailure, ownerId, sameOrigin, validWorkId } from "./work-api";
import { readBoundedBody } from "./integrations/http";
import { chatUploadMediaType, safeChatFilename, type ChatMediaType } from "./chat-upload-policy";
import { createMinioStore } from "./storage/minio";

const testSchema = process.env.NODE_ENV !== "production" ? process.env.E2E_JOB_SCHEMA : undefined;
if (testSchema && !/^playground_e2e_[a-f0-9]{16}$/.test(testSchema)) throw new Error("Invalid isolated test schema");
const schema = `"${testSchema ?? "chat"}"`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000 });

export { apiFailure, ownerId, sameOrigin, validWorkId };
export const chatPool = pool;

export type ConversationRow = { id: string; title: string; created_at: Date; updated_at: Date };
export type MessageRow = {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: Date;
  attachment_filename: string | null;
  attachment_media_type: ChatMediaType | null;
  attachment_size_bytes: number | null;
};
export type StoredAttachment = {
  filename: string;
  media_type: ChatMediaType;
  size_bytes: number;
  object_key: string;
  sha256: string;
};

export function publicConversation(row: ConversationRow) {
  return { id: row.id, title: row.title, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString() };
}
export function publicMessage(row: MessageRow) {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    createdAt: row.created_at.toISOString(),
    attachment: row.attachment_filename && row.attachment_media_type && typeof row.attachment_size_bytes === "number"
      ? { filename: row.attachment_filename, mediaType: row.attachment_media_type, size: row.attachment_size_bytes }
      : null,
  };
}
export async function conversation(client: Pool | PoolClient, id: string, owner: string, lock = false): Promise<ConversationRow | null> {
  const result = await client.query<ConversationRow>(`SELECT id, title, created_at, updated_at FROM ${schema}.conversations WHERE id = $1 AND owner_id = $2${lock ? " FOR UPDATE" : ""}`, [id, owner]);
  return result.rows[0] ?? null;
}
export async function messages(client: Pool | PoolClient, id: string): Promise<MessageRow[]> {
  return (await client.query<MessageRow>(
    `SELECT m.id, m.conversation_id, m.role, m.content, m.created_at,
            a.filename AS attachment_filename, a.media_type AS attachment_media_type,
            a.size_bytes AS attachment_size_bytes
     FROM ${schema}.messages m
     LEFT JOIN ${schema}.message_attachments a ON a.message_id = m.id
     WHERE m.conversation_id = $1 ORDER BY m.created_at, m.id`,
    [id],
  )).rows;
}
export async function getConversationAttachment(conversationId: string, messageId: string, owner: string): Promise<StoredAttachment | null> {
  const result = await pool.query<StoredAttachment>(
    `SELECT a.filename, a.media_type, a.size_bytes, a.object_key, a.sha256
     FROM ${schema}.message_attachments a
     JOIN ${schema}.messages m ON m.id = a.message_id
     JOIN ${schema}.conversations c ON c.id = m.conversation_id
     WHERE c.id = $1 AND c.owner_id = $2 AND m.id = $3 AND m.role = 'user'`,
    [conversationId, owner, messageId],
  );
  return result.rows[0] ?? null;
}
export async function listConversations(owner: string): Promise<ConversationRow[]> {
  return (await pool.query<ConversationRow>(`SELECT id, title, created_at, updated_at FROM ${schema}.conversations WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 100`, [owner])).rows;
}
export async function createConversation(owner: string): Promise<ConversationRow> {
  return (await pool.query<ConversationRow>(`INSERT INTO ${schema}.conversations (id, owner_id, title) VALUES ($1,$2,$3) RETURNING id,title,created_at,updated_at`, [randomUUID(), owner, "New conversation"])).rows[0];
}
export async function deleteConversation(id: string, owner: string): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await conversation(client, id, owner, true);
    if (!current) { await client.query("ROLLBACK"); return false; }
    const attachments = await client.query<{ object_key: string }>(
      `SELECT a.object_key FROM ${schema}.message_attachments a
       JOIN ${schema}.messages m ON m.id = a.message_id
       WHERE m.conversation_id = $1`,
      [id],
    );
    if (attachments.rowCount) {
      const store = createMinioStore();
      for (const attachment of attachments.rows) await store.delete(attachment.object_key);
    }
    await client.query(`DELETE FROM ${schema}.conversations WHERE id=$1 AND owner_id=$2`, [id, owner]);
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function appendTurn(id: string, owner: string, requestId: string, content: string, file: File | null = null): Promise<MessageRow[] | null> {
  const client = await pool.connect();
  let uploadedObject: { key: string; store: ReturnType<typeof createMinioStore> } | null = null;
  try {
    await client.query("BEGIN");
    const current = await conversation(client, id, owner, true);
    if (!current) { await client.query("ROLLBACK"); return null; }
    const fileBytes = file ? Buffer.from(await file.arrayBuffer()) : null;
    const filename = file ? safeChatFilename(file.name) : null;
    const mediaType = file ? chatUploadMediaType(file.name) : null;
    if (file && (!mediaType || !fileBytes?.length)) throw new Error("Invalid chat attachment");
    const fileHash = fileBytes ? createHash("sha256").update(fileBytes).digest("hex") : null;
    const previousRequest = await client.query<{
      role: string;
      content: string;
      filename: string | null;
      media_type: ChatMediaType | null;
      size_bytes: number | null;
      sha256: string | null;
    }>(
      `SELECT m.role, m.content, a.filename, a.media_type, a.size_bytes, a.sha256
       FROM ${schema}.messages m
       LEFT JOIN ${schema}.message_attachments a ON a.message_id = m.id
       WHERE m.conversation_id=$1 AND m.request_id=$2`,
      [id, requestId],
    );
    if (previousRequest.rowCount) {
      const previousUser = previousRequest.rows.find((row) => row.role === "user");
      const sameAttachment = file
        ? previousUser?.filename === filename &&
          previousUser.media_type === mediaType &&
          previousUser.size_bytes === file.size &&
          previousUser.sha256 === fileHash
        : previousUser?.filename === null;
      if (previousUser?.content !== content || !previousRequest.rows.some((row) => row.role === "assistant") || !sameAttachment) throw new Error("Idempotency conflict");
      const existing = await messages(client, id);
      await client.query("COMMIT");
      return existing;
    }
    const existing = await messages(client, id);
    if (file && existing.some((message) => message.attachment_filename !== null)) {
      throw new ChatAttachmentLimitError();
    }
    const recent = existing.slice(-40).map(({ role, content: text, attachment_filename }) => ({
      role,
      content: attachment_filename ? text + "\n\n[Document attached]" : text,
    }));
    const providerUserTurn = {
      role: "user" as const,
      content: file ? `${content}\n\n[Document attached to this turn]` : content,
    };
    const message = recent.length
      ? [...recent, providerUserTurn]
          .map((turn) => `${turn.role === "user" ? "User" : "Assistant"}:\n${turn.content}`)
          .join("\n\n")
      : providerUserTurn.content;
    const endpoint = new URL(process.env.CHAT_API_URL ?? "http://127.0.0.1:5000");
    if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.pathname !== "/" || endpoint.search || endpoint.hash) throw new Error("Invalid chat service origin");
    const form = new FormData();
    form.set("message", message);
    if (file) form.set("file", file, safeChatFilename(file.name));
    const response = await fetch(new URL("/api/v1/chat", endpoint), { method: "POST", body: form, redirect: "error", signal: AbortSignal.timeout(65000), cache: "no-store" });
    if (!response.ok) throw new ChatUpstreamError(response.status);
    let data: unknown;
    try { data = JSON.parse(new TextDecoder().decode(await readBoundedBody(response, 512 * 1024))); }
    catch { throw new ChatUpstreamError(502); }
    if (!data || typeof data !== "object" || !("answer" in data) || typeof data.answer !== "string" || !data.answer.trim() || data.answer.length > 100000) throw new ChatUpstreamError(502);
    const userMessageId = randomUUID();
    await client.query(`INSERT INTO ${schema}.messages (id,conversation_id,request_id,role,content) VALUES ($1,$2,$3,'user',$4),($5,$2,$3,'assistant',$6)`, [userMessageId, id, requestId, content, randomUUID(), data.answer]);
    if (file && fileBytes && filename && mediaType && fileHash) {
      const objectKey = "chat/" + id + "/" + randomUUID();
      const store = createMinioStore();
      await store.put(objectKey, fileBytes, mediaType);
      uploadedObject = { key: objectKey, store };
      await client.query(
        `INSERT INTO ${schema}.message_attachments (message_id, filename, media_type, size_bytes, object_key, sha256)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [userMessageId, filename, mediaType, fileBytes.byteLength, objectKey, fileHash],
      );
    }
    await client.query(`UPDATE ${schema}.conversations SET title = CASE WHEN title = 'New conversation' THEN $3 ELSE title END, updated_at=clock_timestamp() WHERE id=$1 AND owner_id=$2`, [id, owner, content.slice(0, 120)]);
    const result = await messages(client, id);
    await client.query("COMMIT");
    uploadedObject = null;
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (uploadedObject) {
      const unreferenced = await pool.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM ${schema}.message_attachments WHERE object_key = $1
         ) AS exists`,
        [uploadedObject.key],
      ).then((reference) => !reference.rows[0]?.exists, () => false);
      if (unreferenced) await uploadedObject.store.delete(uploadedObject.key).catch(() => undefined);
    }
    throw error;
  } finally {
    client.release();
  }
}

export class ChatUpstreamError extends Error {
  constructor(readonly status: number) { super("Chat service failed"); }
}

export class ChatAttachmentLimitError extends Error {
  constructor() { super("Conversation already has an attachment"); }
}
