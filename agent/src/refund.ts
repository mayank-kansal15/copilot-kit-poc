import type { AIMessage } from "@langchain/core/messages";
import { ToolMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import { Command, interrupt } from "@langchain/langgraph";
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

// Same pattern: the graph routes this call to approve -> issue. The call is only a trigger;
// amount, method and reason come from the shared refund case (including the user's edits).
export const submitRefundCase = tool(async () => "", {
  name: "submit_refund_case",
  description:
    "Submit the drafted refund case for human approval and issue it once approved. " +
    "Use only when the user asks to submit, issue or approve the refund. Takes no arguments.",
  schema: z.object({}),
});

// Same pattern: the graph routes this call to the discard node.
export const discardRefundCase = tool(async () => "", {
  name: "discard_refund_case",
  description: "Discard the drafted refund case. Use when the user wants to cancel, drop or discard the draft. Takes no arguments.",
  schema: z.object({}),
});

function pendingCall(state: AgentStateType, name: string) {
  const call = (state.messages.at(-1) as AIMessage).tool_calls?.find((c) => c.name === name);
  if (!call?.id) throw new Error(`No pending ${name} call`);
  return { id: call.id, name, args: call.args };
}

const result = (call: { id: string; name: string }, content: string) =>
  new ToolMessage({ tool_call_id: call.id, name: call.name, content });

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export async function lookup(state: AgentStateType, config: RunnableConfig) {
  const call = pendingCall(state, startRefundCase.name);
  const args = call.args as { order_id: number; reason: string };
  const label = `Looking up order #${args.order_id}`;
  const base: RefundCase = {
    orderId: args.order_id,
    status: "working",
    totalCents: 0,
    eligibility: null,
    reason: args.reason,
    amountCents: 0,
    method: "original_payment",
    steps: [{ label, done: false }],
  };
  // Mid-node update: the UI shows the step now, not when the node finishes.
  await copilotkitEmitState(config, { refundCase: base });

  const order = JSON.parse(await ordersApi(`/orders/${args.order_id}`, config));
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

// Standing preferences the support agent asked us to remember (loaded into state by the recall node).
const preferences = (state: AgentStateType) =>
  state.memories.length ? `\nThe support agent's standing preferences (apply them to method and wording): ${state.memories.join("; ")}` : "";

export async function draft(state: AgentStateType, config: RunnableConfig) {
  const call = pendingCall(state, startRefundCase.name);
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
      ["user", `Customer's reason: ${rc.reason}\nOrder: ${order}${preferences(state)}`],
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

export async function approve(state: AgentStateType) {
  const call = pendingCall(state, submitRefundCase.name);
  const rc = state.refundCase;
  if (!rc || rc.status !== "drafted") {
    return new Command({
      goto: "chat",
      update: { messages: [result(call, "There is no drafted refund case to submit. Start one with start_refund_case.")] },
    });
  }

  // Human-in-the-loop: the run pauses here until the user answers in the browser.
  // On resume this node runs again from the top, so nothing above may have side effects.
  const decision = interrupt({ orderId: rc.orderId, amountCents: rc.amountCents, method: rc.method, reason: rc.reason });

  // Cancelling the card resumes with a marker object, so only an explicit approval counts.
  if ((decision as { approved?: boolean } | null)?.approved === true) return new Command({ goto: "issue" });

  return new Command({
    goto: "chat",
    update: {
      refundCase: { ...rc, status: "cancelled", steps: [...rc.steps, { label: "Rejected by user", done: true }] },
      messages: [result(call, "The user rejected the refund. Nothing was issued.")],
    },
  });
}

export function discard(state: AgentStateType) {
  const call = pendingCall(state, discardRefundCase.name);
  const rc = state.refundCase;
  if (!rc || rc.status !== "drafted") {
    return { messages: [result(call, "There is no drafted refund case to discard.")] };
  }
  return {
    refundCase: { ...rc, status: "cancelled" as const, steps: [...rc.steps, { label: "Discarded by user", done: true }] },
    messages: [result(call, `The draft refund for order #${rc.orderId} was discarded. Nothing was issued.`)],
  };
}

export async function issue(state: AgentStateType, config: RunnableConfig) {
  const call = pendingCall(state, submitRefundCase.name);
  const rc = state.refundCase!;
  const response = JSON.parse(
    await ordersApi(`/orders/${rc.orderId}/refund`, config, {
      amount_cents: rc.amountCents,
      reason: rc.reason,
      method: rc.method,
    }),
  );

  if (!response.id) {
    return {
      refundCase: { ...rc, status: "error" as const, eligibility: { eligible: false, message: response.message } },
      messages: [result(call, `Refund failed: ${response.message}`)],
    };
  }
  const label = `Refunded ${dollars(rc.amountCents)}`;
  return {
    refundCase: { ...rc, status: "refunded" as const, steps: [...rc.steps, { label, done: true }] },
    messages: [result(call, `Refund issued for order #${rc.orderId}: ${dollars(rc.amountCents)} via ${rc.method.replace("_", " ")}.`)],
  };
}
