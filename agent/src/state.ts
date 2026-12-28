import { Annotation } from "@langchain/langgraph";
import { CopilotKitStateAnnotation } from "@copilotkit/sdk-js/langgraph";

// Shared with the UI (mirrored in web/src/lib/types.ts). Keep it JSON-only and free of secrets:
// everything in graph state is visible to the browser.
export interface RefundCase {
  orderId: number;
  status: "working" | "drafted" | "ineligible" | "error" | "refunded" | "cancelled";
  totalCents: number;
  eligibility: { eligible: boolean; message: string } | null;
  reason: string;
  amountCents: number;
  method: "original_payment" | "store_credit";
  steps: { label: string; done: boolean }[];
}

// CopilotKitStateAnnotation carries `messages` and `copilotkit` (frontend context + actions).
export const AgentState = Annotation.Root({
  ...CopilotKitStateAnnotation.spec,
  refundCase: Annotation<RefundCase | null>({ reducer: (_, next) => next, default: () => null }),
  memories: Annotation<string[]>({ reducer: (_, next) => next, default: () => [] }),
});

export type AgentStateType = typeof AgentState.State;
