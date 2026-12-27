import { ChatOpenAI } from "@langchain/openai";
import { SystemMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import { END, START, StateGraph } from "@langchain/langgraph";
import { convertActionsToDynamicStructuredTools } from "@copilotkit/sdk-js/langgraph";
import { AgentState, type AgentStateType } from "./state.js";

const model = new ChatOpenAI({ model: "gpt-4o", temperature: 0 });

const SYSTEM_PROMPT = `You are an order-support copilot for a support agent at an e-commerce company.
Be concise. Never invent order data.`;

// App context registered in the UI with useAgentContext arrives in state.copilotkit.context.
function withContext(context: { description: string; value: string }[] = []) {
  if (!context.length) return SYSTEM_PROMPT;
  const lines = context.map((c) => `- ${c.description}: ${c.value}`).join("\n");
  return `${SYSTEM_PROMPT}\n\nWhat the user currently sees in the app:\n${lines}`;
}

async function chat(state: AgentStateType, config: RunnableConfig) {
  const tools = convertActionsToDynamicStructuredTools(state.copilotkit?.actions ?? []);
  const llm = tools.length ? model.bindTools(tools) : model;
  const response = await llm.invoke([new SystemMessage(withContext(state.copilotkit?.context)), ...state.messages], config);
  return { messages: [response] };
}

export const graph = new StateGraph(AgentState)
  .addNode("chat", chat)
  .addEdge(START, "chat")
  .addEdge("chat", END)
  .compile();
