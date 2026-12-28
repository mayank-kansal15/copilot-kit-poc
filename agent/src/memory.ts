import type { RunnableConfig } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { db } from "./db.js";
import type { AgentStateType } from "./state.js";

// Long-term memory: durable facts per support agent, shared across conversations (threads).
// With a handful of facts per user, loading all of them each turn is simpler than searching.
db.exec(`CREATE TABLE IF NOT EXISTS memories (
  user TEXT NOT NULL,
  fact TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user, fact)
)`);

const userOf = (config: RunnableConfig) => config.configurable?.["x-demo-user"] as string | undefined;

export const saveMemory = tool(
  (input, config) => {
    const user = userOf(config);
    if (!user) return "Cannot save: unknown user.";
    db.prepare("INSERT OR IGNORE INTO memories (user, fact, created_at) VALUES (?, ?, ?)").run(
      user,
      input.fact,
      new Date().toISOString(),
    );
    return `Saved: ${input.fact}`;
  },
  {
    name: "save_memory",
    description:
      "Remember a lasting fact or preference about the user for future conversations, " +
      "when they ask you to remember something or state a standing preference (e.g. 'I prefer store credit').",
    schema: z.object({ fact: z.string().describe("One short, self-contained sentence") }),
  },
);

// Runs at the start of every turn: puts the user's memories into shared state, so the prompt,
// the draft step and the UI all see the same list.
export function recall(_state: AgentStateType, config: RunnableConfig) {
  const user = userOf(config);
  const rows = user ? (db.prepare("SELECT fact FROM memories WHERE user = ? ORDER BY created_at").all(user) as { fact: string }[]) : [];
  return { memories: rows.map((r) => r.fact) };
}
