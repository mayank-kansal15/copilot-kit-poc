import { Annotation } from "@langchain/langgraph";
import { CopilotKitStateAnnotation } from "@copilotkit/sdk-js/langgraph";

// CopilotKitStateAnnotation carries `messages` and `copilotkit` (frontend context + actions).
// Fields added here later (refundCase, ...) become the state shared with the UI.
export const AgentState = Annotation.Root({
  ...CopilotKitStateAnnotation.spec,
});

export type AgentStateType = typeof AgentState.State;
