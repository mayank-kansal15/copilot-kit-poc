import { CopilotRuntime } from "@copilotkit/runtime/v2";
import { createCopilotExpressHandler } from "@copilotkit/runtime/v2/express";
import { LangGraphAgent } from "@copilotkit/runtime/langgraph";
import pg from "pg";
import { databaseUrl } from "./db.js";
import { CHAT_SCHEMA, PostgresAgentRunner } from "./postgres-runner.js";

const AGENT_ID = "refund_agent";

const chatDb = new pg.Pool({ connectionString: databaseUrl(), options: "-c search_path=chat" });
await chatDb.query("CREATE SCHEMA IF NOT EXISTS chat");
await chatDb.query(CHAT_SCHEMA);

const runtime = new CopilotRuntime({
  agents: {
    [AGENT_ID]: new LangGraphAgent({
      deploymentUrl: process.env.AGENT_URL ?? "http://localhost:8123",
      graphId: AGENT_ID,
    }),
  },
  // Persists each thread's event history so the chat is replayed after a page reload or server restart.
  // (The agent's own Postgres checkpointer holds the graph state; this holds what the UI renders.)
  runner: new PostgresAgentRunner(chatDb),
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
