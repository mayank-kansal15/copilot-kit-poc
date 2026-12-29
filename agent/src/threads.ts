import type { Pool } from "pg";
import type { ThreadSaver } from "@langchain/langgraph-api/experimental/embed";

// Thread registry for the embedded LangGraph API server. Conversation state itself lives in the
// checkpointer; this table only records which threads exist and which graph they belong to.
export function postgresThreads(pool: Pool): ThreadSaver {
  return {
    // The embed routes treat a missing thread as null, despite the non-nullable declared type.
    get: async (id) => {
      const { rows } = await pool.query("SELECT id, metadata FROM threads WHERE id = $1", [id]);
      return (rows[0] && { thread_id: rows[0].id, metadata: rows[0].metadata }) as never;
    },
    set: async (id, { kind, metadata }) => {
      // A patch adds to the stored metadata, anything else replaces it.
      const merged = kind === "patch" ? "threads.metadata || EXCLUDED.metadata" : "EXCLUDED.metadata";
      const { rows } = await pool.query(
        `INSERT INTO threads (id, metadata) VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET metadata = ${merged}, updated_at = now()
         RETURNING id, metadata`,
        [id, JSON.stringify(metadata)],
      );
      return { thread_id: rows[0].id, metadata: rows[0].metadata };
    },
    delete: async (id) => {
      await pool.query("DELETE FROM threads WHERE id = $1", [id]);
    },
  };
}
