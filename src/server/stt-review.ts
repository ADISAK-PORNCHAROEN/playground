import { Pool } from "pg";

const schema = process.env.NODE_ENV !== "production" ? process.env.E2E_JOB_SCHEMA : undefined;
if (schema && !/^playground_e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
export const prefix = `"${schema ?? "app"}"`;
export const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 5000 });

export { segmentsOf } from "@/features/workbench/stt-transcript";

