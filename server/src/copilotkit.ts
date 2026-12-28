import { CopilotRuntime } from "@copilotkit/runtime/v2";
import { createCopilotExpressHandler } from "@copilotkit/runtime/v2/express";
import { LangGraphAgent } from "@copilotkit/runtime/langgraph";
import { SqliteAgentRunner } from "@copilotkit/sqlite-runner";

const AGENT_ID = "refund_agent";

const runtime = new CopilotRuntime({
  agents: {
    [AGENT_ID]: new LangGraphAgent({
      deploymentUrl: process.env.AGENT_URL ?? "http://localhost:8123",
      graphId: AGENT_ID,
    }),
  },
  // Persists each thread's event history so the chat is replayed after a page reload or server restart.
  // (The agent's own SQLite checkpointer holds the graph state; this holds what the UI renders.)
  runner: new SqliteAgentRunner({ dbPath: process.env.CHAT_DB_FILE ?? "chat.db" }),
  // Threads belong to the user whose request created them: the same x-demo-user the Orders API sees.
  identifyUser: (request) => {
    const id = request.headers.get("x-demo-user") ?? "";
    return { id, name: id };
  },
});

export const copilotkit = createCopilotExpressHandler({
  runtime,
  basePath: "/api/copilotkit",
});
