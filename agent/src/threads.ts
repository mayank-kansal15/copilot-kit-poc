import type { Database } from "better-sqlite3";
import type { ThreadSaver } from "@langchain/langgraph-api/experimental/embed";

type Metadata = Record<string, unknown>;

// Thread registry for the embedded LangGraph API server. Conversation state itself lives in the
// checkpointer; this table only records which threads exist and which graph they belong to.
export function sqliteThreads(db: Database): ThreadSaver {
  db.exec(`CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    metadata TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);

  const select = db.prepare("SELECT id, metadata FROM threads WHERE id = ?");
  const upsert = db.prepare(`INSERT INTO threads (id, metadata, created_at, updated_at) VALUES (@id, @metadata, @now, @now)
    ON CONFLICT(id) DO UPDATE SET metadata = @metadata, updated_at = @now`);

  const read = (id: string) => {
    const row = select.get(id) as { id: string; metadata: string } | undefined;
    return row && { thread_id: row.id, metadata: JSON.parse(row.metadata) as Metadata };
  };

  return {
    // The embed routes treat a missing thread as null, despite the non-nullable declared type.
    get: async (id) => read(id) as never,
    set: async (id, { kind, metadata }) => {
      const merged = kind === "patch" ? { ...read(id)?.metadata, ...metadata } : { ...metadata };
      upsert.run({ id, metadata: JSON.stringify(merged), now: new Date().toISOString() });
      return read(id)!;
    },
    delete: async (id) => {
      db.prepare("DELETE FROM threads WHERE id = ?").run(id);
    },
  };
}
