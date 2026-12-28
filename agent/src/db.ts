import Database from "better-sqlite3";

// One SQLite file for everything the agent persists: graph checkpoints, the thread registry
// and per-user memories.
export const db = new Database(process.env.AGENT_DB_FILE ?? "agent.db");
db.pragma("journal_mode = WAL");
