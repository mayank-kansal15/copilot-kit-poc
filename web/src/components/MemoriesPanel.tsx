import { useAgent } from '@copilotkit/react-core/v2'
import { AGENT_ID } from '../lib/agent.ts'

// Long-term memory the agent loaded at the start of the turn (shared state). It survives new conversations.
export default function MemoriesPanel() {
  const { agent } = useAgent({ agentId: AGENT_ID })
  const memories = (agent.state as { memories?: string[] } | undefined)?.memories ?? []
  if (!memories.length) return null
  return (
    <section className="refund-case">
      <strong>Remembered about you</strong>
      <ul className="steps">
        {memories.map((m) => <li key={m}>• {m}</li>)}
      </ul>
    </section>
  )
}
