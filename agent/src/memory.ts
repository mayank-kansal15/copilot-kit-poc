import type { RunnableConfig } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { pool } from "./db.js";
import type { AgentStateType } from "./state.js";

// Long-term memory: durable facts per support agent, shared across conversations (threads).
// With a handful of facts per user, loading all of them each turn is simpler than searching.
const userOf = (config: RunnableConfig) => config.configurable?.["x-demo-user"] as string | undefined;

export const saveMemory = tool(
  async (input, config) => {
    const user = userOf(config);
    if (!user) return "Cannot save: unknown user.";
    await pool.query("INSERT INTO memories (user_id, fact) VALUES ($1, $2) ON CONFLICT DO NOTHING", [user, input.fact]);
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
export async function recall(_state: AgentStateType, config: RunnableConfig) {
  const user = userOf(config);
  const { rows } = user ? await pool.query<{ fact: string }>("SELECT fact FROM memories WHERE user_id = $1 ORDER BY created_at", [user]) : { rows: [] };
  return { memories: rows.map((r) => r.fact) };
}
