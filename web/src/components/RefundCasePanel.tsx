import { useEffect, useState } from 'react'
import { useAgent, useCopilotKit, useHumanInTheLoop } from '@copilotkit/react-core/v2'
import { z } from 'zod'
import { AGENT_ID } from '../lib/agent.ts'
import { money } from '../lib/format.ts'
import type { RefundCase } from '../lib/types.ts'

const METHODS: { value: RefundCase['method']; label: string }[] = [
  { value: 'original_payment', label: 'Original payment' },
  { value: 'store_credit', label: 'Store credit' },
]

// Shared state: the agent fills this object (agent -> UI), and edits here go back through
// agent.setState (UI -> agent), so the agent sees them on its next run.
export default function RefundCasePanel() {
  const { agent } = useAgent({ agentId: AGENT_ID })
  const { copilotkit } = useCopilotKit()
  const state = (agent.state ?? {}) as { refundCase?: RefundCase | null }
  const rc = state.refundCase

  // The run pauses on the approval card while the case is still 'drafted'; lock the panel until the next run starts.
  const [awaitingApproval, setAwaitingApproval] = useState(false)
  useEffect(() => {
    const sub = agent.subscribe({
      onCustomEvent: ({ event }) => event.name === 'on_interrupt' && setAwaitingApproval(true),
      onRunFinishedEvent: (p) => p.outcome === 'interrupt' && setAwaitingApproval(true),
      onRunStartedEvent: () => setAwaitingApproval(false),
    })
    return () => sub.unsubscribe()
  }, [agent])

  // Human-in-the-loop (model-driven): the LLM calls this client-side tool when it needs an answer, and the run
  // waits until respond() is called. Compare with the approval card, where the graph itself pauses in interrupt().
  useHumanInTheLoop(
    {
      name: 'choose_refund_method',
      description: 'Ask the user how the refund should be paid out. Use when they want a different method but did not say which.',
      parameters: z.object({}),
      render: ({ status, respond }) => {
        if (status !== 'executing' || !respond) return <></>
        const choose = (method: RefundCase['method']) => {
          const current = (agent.state ?? {}) as { refundCase?: RefundCase | null }
          if (current.refundCase) agent.setState({ ...current, refundCase: { ...current.refundCase, method } })
          respond(`User chose ${method.replace('_', ' ')}`)
        }
        return (
          <div className="order-card">
            <strong>How should the refund be paid out?</strong>
            <div className="actions">
              {METHODS.map((m) => <button key={m.value} onClick={() => choose(m.value)}>{m.label}</button>)}
            </div>
          </div>
        )
      },
    },
    [agent],
  )

  if (!rc) return null

  const editable = rc.status === 'drafted' && !agent.isRunning && !awaitingApproval
  const edit = (patch: Partial<RefundCase>) => agent.setState({ ...state, refundCase: { ...rc, ...patch } })

  const commitAmount = (input: HTMLInputElement) => {
    const cents = Math.round(Number(input.value) * 100)
    if (!Number.isFinite(cents)) return
    const clamped = Math.min(Math.max(cents, 1), rc.totalCents)
    input.value = (clamped / 100).toFixed(2)
    if (clamped !== rc.amountCents) edit({ amountCents: clamped })
  }

  // Submit goes through the agent: it calls submit_refund_case, which pauses on the approval card.
  const submit = () => {
    agent.addMessage({ id: crypto.randomUUID(), role: 'user', content: 'Submit the refund.' })
    copilotkit.runAgent({ agent }).catch((e) => console.error('run failed', e))
  }
  const discard = () =>
    edit({ status: 'cancelled', steps: [...rc.steps, { label: 'Discarded by user', done: true }] })

  return (
    <section className="refund-case">
      <div className="order-card-head">
        <strong>Refund case · Order #{rc.orderId}</strong>
        <span className={`badge case-${rc.status}`}>{rc.status}</span>
      </div>

      <ul className="steps">
        {rc.steps.map((s) => <li key={s.label}>{s.done ? '✓' : '…'} {s.label}</li>)}
      </ul>

      {rc.status === 'ineligible' || rc.status === 'error' ? (
        <p className="error">{rc.eligibility?.message}</p>
      ) : (
        rc.status === 'drafted' && (
          <div className="case-form">
            <label>
              Amount (max {money(rc.totalCents)})
              <input
                key={rc.amountCents}
                type="number"
                step="0.01"
                defaultValue={(rc.amountCents / 100).toFixed(2)}
                disabled={!editable}
                onBlur={(e) => commitAmount(e.target)}
              />
            </label>
            <label>
              Method
              <select value={rc.method} disabled={!editable} onChange={(e) => edit({ method: e.target.value as RefundCase['method'] })}>
                {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </label>
            <label>
              Reason
              <textarea
                key={rc.reason}
                defaultValue={rc.reason}
                disabled={!editable}
                onBlur={(e) => e.target.value !== rc.reason && edit({ reason: e.target.value })}
              />
            </label>
            <p className="muted">Edits are shared with the agent.</p>
            <div className="actions">
              <button disabled={!editable} onClick={submit}>Submit</button>
              <button className="secondary" disabled={!editable} onClick={discard}>Discard</button>
            </div>
          </div>
        )
      )}
    </section>
  )
}
