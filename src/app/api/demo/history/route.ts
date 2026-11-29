import { Pool } from "pg";
import {
  authenticationFailureResponse,
  requireOwnerWhenEnforced,
} from "@/server/auth";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 5000 });
const testSchema = process.env.NODE_ENV !== "production" ? process.env.E2E_JOB_SCHEMA : undefined;
if (testSchema && !/^playground_e2e_[a-f0-9]{16}$/.test(testSchema)) throw new Error("Invalid isolated test schema");
const table = `"${testSchema ?? "app"}".demo_history`;
const services = ["chat", "ocr", "stt"];
function allowedOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}
export async function GET() {
  try {
    await requireOwnerWhenEnforced();
  } catch (error) {
    const response = authenticationFailureResponse(error);
    if (response) return response;
    throw error;
  }

  try {
    const { rows } = await pool.query(`SELECT id, service, title, upstream_id, status, result, prompt, created_at FROM ${table} ORDER BY updated_at DESC LIMIT 100`);
    return Response.json({ items: rows }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "History is unavailable. Check the database connection." }, { status: 503 });
  }
}
export async function POST(request: Request) {
  try {
    await requireOwnerWhenEnforced();
  } catch (error) {
    const response = authenticationFailureResponse(error);
    if (response) return response;
    throw error;
  }

  if (!allowedOrigin(request)) return Response.json({ error: "Cross-origin requests are not allowed." }, { status: 403 });
  const size = Number(request.headers.get("content-length") ?? 0);
  if (size > 1024 * 1024) return Response.json({ error: "History entry is too large." }, { status: 413 });
  try {
    const data: unknown = await request.json();
    if (!data || typeof data !== "object") return Response.json({ error: "Invalid history entry." }, { status: 400 });
    const fields = Object.fromEntries(Object.entries(data));
    const { id, service, title, upstreamId, status, result, prompt } = fields;
    if ((prompt !== null && (typeof prompt !== "string" || prompt.length > 10000)) || typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || typeof service !== "string" || !services.includes(service) || typeof title !== "string" || title.length < 1 || title.length > 200 || typeof status !== "string" || status.length > 40 || (upstreamId !== null && (typeof upstreamId !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(upstreamId))) || (result !== null && (typeof result !== "string" || result.length > 500000))) return Response.json({ error: "Invalid history entry." }, { status: 400 });
    await pool.query(`INSERT INTO ${table} AS history (id, service, title, upstream_id, status, result, prompt)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, result = COALESCE(EXCLUDED.result, history.result), updated_at = now()
      WHERE history.service = EXCLUDED.service`, [id, service, title, upstreamId, status, result, prompt]);
    return Response.json({ saved: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Could not save history. Check the database connection." }, { status: 503 });
  }
}
