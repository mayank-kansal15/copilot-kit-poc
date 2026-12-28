import { useAgent } from '@copilotkit/react-core/v2'
import { AGENT_ID } from '../lib/agent.ts'
import { money } from '../lib/format.ts'
import type { RefundCase } from '../lib/types.ts'

// Shared state: the agent fills this object (agent -> UI), and edits here go back through
// agent.setState (UI -> agent), so the agent sees them on its next run.
export default function RefundCasePanel() {
  const { agent } = useAgent({ agentId: AGENT_ID })
  const state = (agent.state ?? {}) as { refundCase?: RefundCase | null }
  const rc = state.refundCase
  if (!rc) return null

  const editable = rc.status === 'drafted' && !agent.isRunning
  const edit = (patch: Partial<RefundCase>) => agent.setState({ ...state, refundCase: { ...rc, ...patch } })

  const commitAmount = (input: HTMLInputElement) => {
    const cents = Math.round(Number(input.value) * 100)
    if (!Number.isFinite(cents)) return
    const clamped = Math.min(Math.max(cents, 1), rc.totalCents)
    input.value = (clamped / 100).toFixed(2)
    if (clamped !== rc.amountCents) edit({ amountCents: clamped })
  }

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
                <option value="original_payment">Original payment</option>
                <option value="store_credit">Store credit</option>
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
          </div>
        )
      )}
    </section>
  )
}
