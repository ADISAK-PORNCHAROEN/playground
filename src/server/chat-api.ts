import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { apiFailure, ownerId, sameOrigin, validWorkId } from "./work-api";
import { readBoundedBody } from "./integrations/http";

const testSchema = process.env.NODE_ENV !== "production" ? process.env.E2E_JOB_SCHEMA : undefined;
if (testSchema && !/^playground_e2e_[a-f0-9]{16}$/.test(testSchema)) throw new Error("Invalid isolated test schema");
const schema = `"${testSchema ?? "chat"}"`;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000 });

export { apiFailure, ownerId, sameOrigin, validWorkId };
export const chatPool = pool;

export type ConversationRow = { id: string; title: string; created_at: Date; updated_at: Date };
export type MessageRow = { id: string; role: "user" | "assistant"; content: string; created_at: Date };

export function publicConversation(row: ConversationRow) {
  return { id: row.id, title: row.title, createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString() };
}
export function publicMessage(row: MessageRow) {
  return { id: row.id, role: row.role, content: row.content, createdAt: row.created_at.toISOString() };
}
export async function conversation(client: Pool | PoolClient, id: string, owner: string, lock = false): Promise<ConversationRow | null> {
  const result = await client.query<ConversationRow>(`SELECT id, title, created_at, updated_at FROM ${schema}.conversations WHERE id = $1 AND owner_id = $2${lock ? " FOR UPDATE" : ""}`, [id, owner]);
  return result.rows[0] ?? null;
}
export async function messages(client: Pool | PoolClient, id: string): Promise<MessageRow[]> {
  return (await client.query<MessageRow>(`SELECT id, role, content, created_at FROM ${schema}.messages WHERE conversation_id = $1 ORDER BY created_at, id`, [id])).rows;
}
export async function listConversations(owner: string): Promise<ConversationRow[]> {
  return (await pool.query<ConversationRow>(`SELECT id, title, created_at, updated_at FROM ${schema}.conversations WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 100`, [owner])).rows;
}
export async function createConversation(owner: string): Promise<ConversationRow> {
  return (await pool.query<ConversationRow>(`INSERT INTO ${schema}.conversations (id, owner_id, title) VALUES ($1,$2,$3) RETURNING id,title,created_at,updated_at`, [randomUUID(), owner, "New conversation"])).rows[0];
}
export async function deleteConversation(id: string, owner: string): Promise<boolean> {
  return Boolean((await pool.query(`DELETE FROM ${schema}.conversations WHERE id=$1 AND owner_id=$2`, [id, owner])).rowCount);
}

export async function appendTurn(id: string, owner: string, requestId: string, content: string): Promise<MessageRow[] | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await conversation(client, id, owner, true);
    if (!current) { await client.query("ROLLBACK"); return null; }
    const previousRequest = await client.query<{ role: string; content: string }>(`SELECT role, content FROM ${schema}.messages WHERE conversation_id=$1 AND request_id=$2`, [id, requestId]);
    if (previousRequest.rowCount) {
      if (previousRequest.rows.find((row) => row.role === "user")?.content !== content || !previousRequest.rows.some((row) => row.role === "assistant")) throw new Error("Idempotency conflict");
      const existing = await messages(client, id);
      await client.query("COMMIT");
      return existing;
    }
    const existing = await messages(client, id);
    const recent = existing.slice(-40).map(({ role, content: text }) => ({ role, content: text }));
    const endpoint = new URL(process.env.CHAT_API_URL ?? "http://127.0.0.1:5000");
    if (!["http:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.pathname !== "/" || endpoint.search || endpoint.hash) throw new Error("Invalid chat service origin");
    const response = await fetch(new URL("/api/v1/chat/completions", endpoint), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [...recent, { role: "user", content }] }), redirect: "error", signal: AbortSignal.timeout(65000), cache: "no-store" });
    if (!response.ok) throw new ChatUpstreamError(response.status);
    let data: unknown;
    try { data = JSON.parse(new TextDecoder().decode(await readBoundedBody(response, 512 * 1024))); }
    catch { throw new ChatUpstreamError(502); }
    if (!data || typeof data !== "object" || !("answer" in data) || typeof data.answer !== "string" || !data.answer.trim() || data.answer.length > 100000) throw new ChatUpstreamError(502);
    await client.query(`INSERT INTO ${schema}.messages (id,conversation_id,request_id,role,content) VALUES ($1,$2,$3,'user',$4),($5,$2,$3,'assistant',$6)`, [randomUUID(), id, requestId, content, randomUUID(), data.answer]);
    await client.query(`UPDATE ${schema}.conversations SET title = CASE WHEN title = 'New conversation' THEN $3 ELSE title END, updated_at=clock_timestamp() WHERE id=$1 AND owner_id=$2`, [id, owner, content.slice(0, 120)]);
    const result = await messages(client, id);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export class ChatUpstreamError extends Error {
  constructor(readonly status: number) { super("Chat service failed"); }
}
