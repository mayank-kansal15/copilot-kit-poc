import { ChatOpenAI } from "@langchain/openai";
import { SystemMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import { END, START, StateGraph } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import type { AIMessage } from "@langchain/core/messages";
import { convertActionsToDynamicStructuredTools } from "@copilotkit/sdk-js/langgraph";
import { AgentState, type AgentStateType } from "./state.js";
import { backendTools } from "./tools.js";

const model = new ChatOpenAI({ model: "gpt-4o", temperature: 0 });

const SYSTEM_PROMPT = `You are an order-support copilot for a support agent at an e-commerce company.
Be concise. Never invent order data: look orders up with get_order or list_orders.
If the user asks about the order shown in the app context, you may answer from it without a tool call.
Two kinds of tools:
- get_order / list_orders answer questions in the chat.
- filter_orders / open_order change what the user sees on the Orders page. Use them when the user asks to
  show, filter, find or open orders in the app ("show all damaged orders", "open order 1003"), and do not also call a lookup tool.
get_order and list_orders results are shown to the user as cards in the chat, so do not repeat their fields.
Reply with at most one short sentence that adds something the card does not (for example eligibility advice).`;

// App context registered in the UI with useAgentContext arrives in state.copilotkit.context.
function withContext(context: { description: string; value: string }[] = []) {
  if (!context.length) return SYSTEM_PROMPT;
  const lines = context.map((c) => `- ${c.description}: ${c.value}`).join("\n");
  return `${SYSTEM_PROMPT}\n\nWhat the user currently sees in the app:\n${lines}`;
}

async function chat(state: AgentStateType, config: RunnableConfig) {
  const frontendTools = convertActionsToDynamicStructuredTools(state.copilotkit?.actions ?? []);
  const llm = model.bindTools([...backendTools, ...frontendTools]);
  const response = await llm.invoke([new SystemMessage(withContext(state.copilotkit?.context)), ...state.messages], config);
  return { messages: [response] };
}

// Backend tool calls run in the "tools" node; frontend tool calls end the run so the browser can execute them.
const backendToolNames = new Set<string>(backendTools.map((t) => t.name));
function route(state: AgentStateType) {
  const calls = (state.messages.at(-1) as AIMessage).tool_calls ?? [];
  return calls.some((c) => backendToolNames.has(c.name)) ? "tools" : END;
}

export const graph = new StateGraph(AgentState)
  .addNode("chat", chat)
  .addNode("tools", new ToolNode(backendTools))
  .addEdge(START, "chat")
  .addConditionalEdges("chat", route, ["tools", END])
  .addEdge("tools", "chat")
  .compile();
