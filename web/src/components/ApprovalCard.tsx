import { useInterrupt } from '@copilotkit/react-core/v2'
import { money } from '../lib/format.ts'
import type { RefundCase } from '../lib/types.ts'

interface ApprovalRequest {
  orderId: number
  amountCents: number
  method: RefundCase['method']
  reason: string
}

// The payload given to interrupt() in the agent arrives either as the value itself, a JSON string,
// or wrapped in an interrupt object, depending on the AG-UI path in use.
function toRequest(value: unknown): ApprovalRequest {
  const v = typeof value === 'string' ? JSON.parse(value) : value
  return (v?.metadata?.langgraph?.raw ?? v) as ApprovalRequest
}

// Human-in-the-loop (agent-driven): the graph paused in interrupt(); resolve() resumes it with this payload.
// Only an explicit { approved: true } lets the agent issue the refund.
const render = ({ event, resolve }: { event: { value?: unknown }; resolve: (payload?: unknown) => void }) => {
  const req = toRequest(event.value)
  return (
    <div className="order-card approval">
      <strong>Approve refund?</strong>
      <p>
        {money(req.amountCents)} for order #{req.orderId} via {req.method.replace('_', ' ')}.
      </p>
      <p className="muted">Reason: {req.reason}</p>
      <div className="actions">
        <button onClick={() => resolve({ approved: true })}>Approve</button>
        <button className="secondary" onClick={() => resolve({ approved: false })}>Reject</button>
      </div>
    </div>
  )
}

/** Prebuilt chat: CopilotKit renders the card inside the chat itself. */
export function useApprovalInterrupt() {
  useInterrupt({ render })
}

/** Headless chat: nothing is rendered for us. The hook returns the card to place wherever we want. */
export function useApprovalElement() {
  return useInterrupt({ renderInChat: false, render })
}
