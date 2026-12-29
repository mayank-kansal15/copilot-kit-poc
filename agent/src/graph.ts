import { SystemMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import { END, START, StateGraph } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import type { AIMessage } from "@langchain/core/messages";
import { convertActionsToDynamicStructuredTools } from "@copilotkit/sdk-js/langgraph";
import { AgentState, type AgentStateType } from "./state.js";
import { model } from "./model.js";
import { approve, discard, discardRefundCase, draft, issue, lookup, startRefundCase, submitRefundCase } from "./refund.js";
import { recall, saveMemory } from "./memory.js";
import { backendTools } from "./tools.js";

const SYSTEM_PROMPT = `You are an order-support copilot for a support agent at an e-commerce company.
Be concise. Never invent order data: look orders up with get_order or list_orders.
If the user asks about the order shown in the app context, you may answer from it without a tool call.
Two kinds of tools:
- get_order / list_orders answer questions in the chat.
- filter_orders / open_order change what the user sees on the Orders page. Use them when the user asks to
  show, filter, find or open orders in the app ("show all damaged orders", "open order 1003"), and do not also call a lookup tool.
To refund an order always call start_refund_case; it prepares a draft case that the user reviews and edits in the
Refund Case panel. When a draft is ready, reply with one short sentence pointing to the panel; if the case is
ineligible or failed, just say why.
Only when the user asks to submit, issue or approve the refund, call submit_refund_case. It asks a human to approve,
so never say a refund was issued until its result says so; then report the outcome in one short sentence.
When the user asks to discard, cancel or drop the draft, call discard_refund_case and confirm in one short sentence.
If the user wants a different refund method but does not say which, call choose_refund_method.
When the user asks you to remember something or states a standing preference, call save_memory.
get_order and list_orders results are shown to the user as cards in the chat, so do not repeat their fields.
Reply with at most one short sentence that adds something the card does not (for example eligibility advice).`;

// App context registered in the UI with useAgentContext arrives in state.copilotkit.context.
// The refund case is shared state: the user may have edited it in the panel since the last run.
function buildPrompt(state: AgentStateType) {
  const context = state.copilotkit?.context ?? [];
  let prompt = SYSTEM_PROMPT;
  if (context.length) {
    prompt += `\n\nWhat the user currently sees in the app:\n${context.map((c) => `- ${c.description}: ${c.value}`).join("\n")}`;
  }
  if (state.memories.length) {
    prompt += `\n\nWhat you remember about this user from earlier conversations (apply it):\n${state.memories.map((m) => `- ${m}`).join("\n")}`;
  }
  if (state.refundCase) {
    prompt += `\n\nCurrent refund case (amounts in cents; the user may have edited it): ${JSON.stringify(state.refundCase)}`;
  }
  return prompt;
}

async function chat(state: AgentStateType, config: RunnableConfig) {
  const frontendTools = convertActionsToDynamicStructuredTools(state.copilotkit?.actions ?? []);
  const llm = model.bindTools([...memoryTools, startRefundCase, submitRefundCase, discardRefundCase, ...frontendTools], { parallel_tool_calls: false });
  const response = await llm.invoke([new SystemMessage(buildPrompt(state)), ...state.messages], config);
  return { messages: [response] };
}

// start_refund_case runs lookup -> draft, submit_refund_case runs approve (interrupt) -> issue, discard_refund_case runs discard,
// other backend tools run in "tools",
// and frontend tool calls end the run so the browser can execute them.
const memoryTools = [...backendTools, saveMemory];
const backendToolNames = new Set<string>(memoryTools.map((t) => t.name));
function route(state: AgentStateType) {
  const calls = (state.messages.at(-1) as AIMessage).tool_calls ?? [];
  if (calls.some((c) => c.name === startRefundCase.name)) return "lookup";
  if (calls.some((c) => c.name === submitRefundCase.name)) return "approve";
  if (calls.some((c) => c.name === discardRefundCase.name)) return "discard";
  return calls.some((c) => backendToolNames.has(c.name)) ? "tools" : END;
}

export const graph = new StateGraph(AgentState)
  .addNode("recall", recall)
  .addNode("chat", chat)
  .addNode("tools", new ToolNode(memoryTools))
  .addNode("lookup", lookup)
  .addNode("draft", draft)
  .addNode("approve", approve, { ends: ["issue", "chat"] })
  .addNode("issue", issue)
  .addNode("discard", discard)
  .addEdge(START, "recall")
  .addEdge("recall", "chat")
  .addConditionalEdges("chat", route, ["lookup", "approve", "discard", "tools", END])
  .addConditionalEdges("lookup", (s) => (s.refundCase?.status === "working" ? "draft" : "chat"), ["draft", "chat"])
  .addEdge("draft", "chat")
  .addEdge("issue", "chat")
  .addEdge("discard", "chat")
  .addEdge("tools", "recall")
  .compile();
