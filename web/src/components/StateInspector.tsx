import { useAgent } from '@copilotkit/react-core/v2'
import { AGENT_ID } from '../lib/agent.ts'

// Debug view of the state that is shared with the agent. Chat messages and CopilotKit's own
// channel (actions, context) are hidden to keep the sync readable.
const HIDDEN = new Set(['messages', 'copilotkit'])

export default function StateInspector() {
  const { agent } = useAgent({ agentId: AGENT_ID })
  const shared = Object.fromEntries(Object.entries(agent.state ?? {}).filter(([k]) => !HIDDEN.has(k)))
  return (
    <details className="inspector">
      <summary>Shared agent state (debug)</summary>
      <pre>{JSON.stringify(shared, null, 2)}</pre>
    </details>
  )
}
