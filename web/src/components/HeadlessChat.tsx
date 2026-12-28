import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAgent, useCopilotKit, useRenderToolCall } from '@copilotkit/react-core/v2'
import { AGENT_ID } from '../lib/agent.ts'
import { useApprovalElement } from './ApprovalCard.tsx'

// A chat built from primitives instead of <CopilotSidebar>: useAgent gives messages, run status and
// state; useRenderToolCall turns tool calls into the same cards; useInterrupt hands us the approval card.
export default function HeadlessChat() {
  const { agent } = useAgent({ agentId: AGENT_ID })
  const { copilotkit } = useCopilotKit()
  const renderToolCall = useRenderToolCall()
  const approval = useApprovalElement()
  const [draft, setDraft] = useState('')
  const bottom = useRef<HTMLDivElement>(null)

  // The prebuilt chat replays the thread's history on mount; headless, we ask for it ourselves.
  // (The thread id itself comes from the surrounding CopilotChatConfigurationProvider, see App.)
  useEffect(() => {
    copilotkit.connectAgent({ agent }).catch((e) => console.error('connect failed', e))
  }, [agent, copilotkit])

  type Message = (typeof agent.messages)[number]
  const toolMessageFor = (id: string) =>
    agent.messages.find((x): x is Extract<Message, { role: 'tool' }> => x.role === 'tool' && x.toolCallId === id)

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' })
  }, [agent.messages, agent.isRunning, approval])

  const send = (e: FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text || agent.isRunning) return
    agent.addMessage({ id: crypto.randomUUID(), role: 'user', content: text })
    setDraft('')
    copilotkit.runAgent({ agent }).catch((err) => console.error('run failed', err))
  }

  return (
    <aside className="headless-chat">
      <div className="headless-messages">
        {agent.messages.map((m) => {
          if (m.role === 'user') return <div key={m.id} className="msg user">{typeof m.content === 'string' ? m.content : ''}</div>
          if (m.role !== 'assistant') return null // tool results are shown through their tool call
          return (
            <Fragment key={m.id}>
              {m.content && <div className="msg assistant">{m.content}</div>}
              {m.toolCalls?.map((call) => (
                <Fragment key={call.id}>
                  {renderToolCall({ toolCall: call, toolMessage: toolMessageFor(call.id) })}
                </Fragment>
              ))}
            </Fragment>
          )
        })}
        {approval}
        {agent.isRunning && <div className="muted">Thinking…</div>}
        <div ref={bottom} />
      </div>
      <form onSubmit={send} className="headless-input">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about an order…" />
        <button disabled={agent.isRunning || !draft.trim()}>Send</button>
      </form>
    </aside>
  )
}
