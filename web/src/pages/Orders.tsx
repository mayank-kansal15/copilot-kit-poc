import { useEffect, useState } from 'react'
import { useAgent, useAgentContext, useFrontendTool } from '@copilotkit/react-core/v2'
import { z } from 'zod'
import { AGENT_ID } from '../lib/agent.ts'
import { api } from '../lib/api.ts'
import { day, money } from '../lib/format.ts'
import OrderCard from '../components/OrderCard.tsx'
import MemoriesPanel from '../components/MemoriesPanel.tsx'
import RefundCasePanel from '../components/RefundCasePanel.tsx'
import type { OrderDetail, OrderStatus, OrderSummary, RefundCase } from '../lib/types.ts'

const STATUSES = ['processing', 'shipped', 'delivered', 'refunded'] as const satisfies readonly OrderStatus[]

export default function Orders() {
  const [orders, setOrders] = useState<OrderSummary[]>([])
  const [status, setStatus] = useState<OrderStatus | ''>('')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  // When the agent finishes a refund (shared state), reload the table and the open order.
  const { agent } = useAgent({ agentId: AGENT_ID })
  const refundCase = (agent.state as { refundCase?: RefundCase | null } | undefined)?.refundCase
  const refundedOrderId = refundCase?.status === 'refunded' ? refundCase.orderId : null

  useEffect(() => {
    let stale = false
    const params = new URLSearchParams()
    if (status) params.set('status', status)
    if (query) params.set('q', query)
    api<OrderSummary[]>(`/orders?${params}`).then(
      (data) => !stale && setOrders(data),
      (e) => !stale && setError(e.message),
    )
    return () => {
      stale = true
    }
  }, [status, query, refundedOrderId])

  useEffect(() => {
    if (selectedId === null) return
    api<OrderDetail>(`/orders/${selectedId}`).then(setOrder, (e) => setError(e.message))
  }, [selectedId, refundedOrderId])

  // One-way app -> agent context: the agent can answer "what order am I looking at?" without a tool call.
  useAgentContext({
    description: 'The order the support agent currently has open on the Orders page',
    value: selectedId !== null && order?.id === selectedId ? { ...order } : 'No order is selected',
  })
  useAgentContext({
    description: 'Filters applied to the orders table (empty means no filter)',
    value: { status, query },
  })

  // Frontend tools: the agent calls these, the handlers run in the browser and change the UI.
  useFrontendTool(
    {
      name: 'filter_orders',
      description:
        'Filter the orders table the user is looking at. Omit a field to clear it. ' +
        'query matches customer name or order notes, e.g. "damaged".',
      parameters: z.object({ status: z.enum(STATUSES).optional(), query: z.string().optional() }),
      handler: async ({ status, query }) => {
        setStatus(status ?? '')
        setQuery(query ?? '')
        return 'Table filter updated.'
      },
    },
    [],
  )
  useFrontendTool(
    {
      name: 'open_order',
      description: 'Open an order in the details panel of the Orders page.',
      parameters: z.object({ order_id: z.number().int() }),
      handler: async ({ order_id }) => {
        try {
          await api(`/orders/${order_id}`) // validate first so a bad id does not break the page
        } catch {
          return `Order ${order_id} not found.`
        }
        setSelectedId(order_id)
        return `Opened order #${order_id}.`
      },
    },
    [],
  )

  if (error) return <p className="error">Failed to load: {error}</p>

  return (
    <>
      <div className="toolbar">
        <h1>Orders</h1>
        <div className="filters">
          <input type="search" placeholder="Search customer or notes" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value as OrderStatus | '')}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      <div className="orders">
        <div className="panel">
          <table>
            <thead>
              <tr><th>Order</th><th>Customer</th><th>Status</th><th>Total</th><th>Delivered</th></tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className={o.id === selectedId ? 'selected' : ''} onClick={() => setSelectedId(o.id)}>
                  <td>#{o.id}</td>
                  <td>{o.customer_name}</td>
                  <td><span className={`badge ${o.status}`}>{o.status}</span></td>
                  <td>{money(o.total_cents)}</td>
                  <td>{day(o.delivered_at)}</td>
                </tr>
              ))}
              {orders.length === 0 && <tr><td colSpan={5} className="muted">No matching orders.</td></tr>}
            </tbody>
          </table>
        </div>

        <aside className="detail">
          {order && order.id === selectedId ? <OrderCard order={order} /> : <p className="empty">Select an order to see its details.</p>}
          <RefundCasePanel />
          <MemoriesPanel />
        </aside>
      </div>
    </>
  )
}
