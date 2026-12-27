import { CopilotRuntime } from "@copilotkit/runtime/v2";
import { createCopilotExpressHandler } from "@copilotkit/runtime/v2/express";
import { LangGraphAgent } from "@copilotkit/runtime/langgraph";

const AGENT_ID = "refund_agent";

const runtime = new CopilotRuntime({
  agents: {
    [AGENT_ID]: new LangGraphAgent({
      deploymentUrl: process.env.AGENT_URL ?? "http://localhost:8123",
      graphId: AGENT_ID,
    }),
  },
});

export const copilotkit = createCopilotExpressHandler({
  runtime,
  basePath: "/api/copilotkit",
});
