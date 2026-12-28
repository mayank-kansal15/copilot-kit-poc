import type { AIMessage } from "@langchain/core/messages";
import { ToolMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import { copilotkitCustomizeConfig, copilotkitEmitState } from "@copilotkit/sdk-js/langgraph";
import { z } from "zod";
import { model } from "./model.js";
import type { AgentStateType, RefundCase } from "./state.js";
import { ordersApi } from "./tools.js";

// Never executed: the graph routes this call to the lookup -> draft nodes instead of the ToolNode.
// It exists so the model can ask for a refund case and the call gets a proper tool result.
export const startRefundCase = tool(async () => "", {
  name: "start_refund_case",
  description:
    "Start a refund case for an order. Use it whenever the user wants to refund an order. " +
    "It prepares a draft that the user reviews and edits in the app; it does not issue the refund.",
  schema: z.object({
    order_id: z.number().int(),
    reason: z.string().describe("Why the customer wants a refund, in the user's words"),
  }),
});

function pendingCall(state: AgentStateType) {
  const call = (state.messages.at(-1) as AIMessage).tool_calls?.find((c) => c.name === startRefundCase.name);
  if (!call?.id) throw new Error("No pending start_refund_case call");
  return { id: call.id, args: call.args as { order_id: number; reason: string } };
}

const result = (call: { id: string }, content: string) =>
  new ToolMessage({ tool_call_id: call.id, name: startRefundCase.name, content });

export async function lookup(state: AgentStateType, config: RunnableConfig) {
  const call = pendingCall(state);
  const label = `Looking up order #${call.args.order_id}`;
  const base: RefundCase = {
    orderId: call.args.order_id,
    status: "working",
    totalCents: 0,
    eligibility: null,
    reason: call.args.reason,
    amountCents: 0,
    method: "original_payment",
    steps: [{ label, done: false }],
  };
  // Mid-node update: the UI shows the step now, not when the node finishes.
  await copilotkitEmitState(config, { refundCase: base });

  const order = JSON.parse(await ordersApi(`/orders/${call.args.order_id}`, config));
  const steps = [{ label, done: true }];
  if (!order.id) {
    return { refundCase: { ...base, status: "error", steps, eligibility: { eligible: false, message: order.message } }, messages: [result(call, `Cannot start the refund: ${order.message}`)] };
  }

  const eligibility = order.refund_eligibility as RefundCase["eligibility"] & {};
  const refundCase: RefundCase = { ...base, totalCents: order.total_cents, amountCents: order.total_cents, eligibility, steps };
  if (!eligibility.eligible) {
    return { refundCase: { ...refundCase, status: "ineligible" }, messages: [result(call, `Order is not eligible for a refund: ${eligibility.message}`)] };
  }
  return { refundCase };
}

const draftSchema = z.object({
  amount_cents: z.number().int().describe("Refund amount in cents"),
  reason: z.string().describe("Short, professional refund reason for the record"),
  method: z.enum(["original_payment", "store_credit"]),
});

export async function draft(state: AgentStateType, config: RunnableConfig) {
  const call = pendingCall(state);
  const rc = state.refundCase!;
  const steps = [...rc.steps, { label: "Drafting refund", done: false }];
  await copilotkitEmitState(config, { refundCase: { ...rc, steps } });

  const order = await ordersApi(`/orders/${rc.orderId}`, config);
  // Keep this internal LLM call out of the chat stream: no streamed text, no tool-call events.
  const quiet = copilotkitCustomizeConfig(config, { emitMessages: false, emitToolCalls: false });
  const proposal = await model.withStructuredOutput(draftSchema, { name: "refund_draft" }).invoke(
    [
      ["system", "Draft a refund for a support agent to review. Refund the full total unless the problem affects only some items, " +
        "then refund just those items. Never exceed the order total. Default to original_payment."],
      ["user", `Customer's reason: ${rc.reason}\nOrder: ${order}`],
    ],
    quiet,
  );

  const amountCents = Math.min(Math.max(proposal.amount_cents, 1), rc.totalCents);
  const refundCase: RefundCase = {
    ...rc,
    status: "drafted",
    reason: proposal.reason,
    amountCents,
    method: proposal.method,
    steps: steps.map((s) => ({ ...s, done: true })),
  };
  return {
    refundCase,
    messages: [result(call, `Draft ready for order #${rc.orderId}. The user reviews and edits it in the Refund Case panel.`)],
  };
}
