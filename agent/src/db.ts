import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not set (see .env.example).");

// Everything the agent persists lives in the `agent` schema: graph checkpoints (created by the
// checkpointer, see server.ts), the thread registry and per-user memories.
export const pool = new pg.Pool({ connectionString, options: "-c search_path=agent" });

await pool.query("CREATE SCHEMA IF NOT EXISTS agent");
await pool.query(`
CREATE TABLE IF NOT EXISTS threads (
  id         TEXT PRIMARY KEY,
  metadata   JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS memories (
  user_id    TEXT NOT NULL,
  fact       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, fact)
);
`);
