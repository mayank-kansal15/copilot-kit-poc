import { serve } from "@hono/node-server";
import { createEmbedServer } from "@langchain/langgraph-api/experimental/embed";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { Hono } from "hono";
import { pool } from "./db.js";
import { graph } from "./graph.js";
import { AgentState } from "./state.js";
import { postgresThreads } from "./threads.js";

// Self-hosted LangGraph API: the graph runs in this process with a Postgres checkpointer, so threads
// (messages + shared refund case + pending interrupts) survive restarts. The CopilotKit runtime
// talks to this exactly as it would to `langgraphjs dev` or LangGraph Platform.
const GRAPH_ID = "refund_agent";
const USER_HEADER = "x-demo-user";

const checkpointer = new PostgresSaver(pool, undefined, { schema: "agent" });
await checkpointer.setup(); // creates the checkpoint tables when missing

const threads = postgresThreads(pool);
const embed = createEmbedServer({
  graph: { [GRAPH_ID]: graph },
  threads,
  checkpointer,
});

// The embed server has no /assistants routes, which the AG-UI LangGraph agent calls on every run.
// Here assistant id == graph id, the same convention the embed run routes use.
const stateKeys = Object.fromEntries(Object.keys(AgentState.spec).map((key) => [key, {}]));
const stateSchema = { type: "object", properties: stateKeys };
const assistant = {
  assistant_id: GRAPH_ID,
  graph_id: GRAPH_ID,
  name: GRAPH_ID,
  config: {},
  metadata: {},
  version: 1,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

// The platform copies x-* request headers into config.configurable; the embed server does not.
// The tools read the calling user from there, so do the same for runs.
async function withUserInConfig(req: Request): Promise<Request> {
  const user = req.headers.get(USER_HEADER);
  if (!user || req.method !== "POST" || !new URL(req.url).pathname.endsWith("/runs/stream")) return req;
  const body = await req.json();
  body.config = { ...body.config, configurable: { ...body.config?.configurable, [USER_HEADER]: user } };
  const headers = new Headers(req.headers);
  headers.delete("content-length");
  return new Request(req.url, { method: req.method, headers, body: JSON.stringify(body), signal: req.signal });
}

const app = new Hono();
app.post("/assistants/search", (c) => c.json([assistant]));
app.get("/assistants/:id/graph", async (c) => c.json((await graph.getGraphAsync()).toJSON()));
app.get("/assistants/:id/schemas", (c) =>
  c.json({
    graph_id: GRAPH_ID,
    input_schema: stateSchema,
    output_schema: stateSchema,
    state_schema: stateSchema,
    config_schema: { type: "object", properties: {} },
  }),
);
app.get("/threads/:id", async (c, next) => {
  if (!(await threads.get(c.req.param("id")))) return c.json({ error: "Thread not found" }, 404);
  return next();
});
app.all("*", async (c) => embed.fetch(await withUserInConfig(c.req.raw)));

const port = Number(process.env.AGENT_PORT ?? 8123);
serve({ fetch: app.fetch, port }, () => console.log(`agent listening on :${port}`));
