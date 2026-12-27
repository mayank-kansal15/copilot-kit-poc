import { useEffect, useState } from 'react'
import { useAgentContext } from '@copilotkit/react-core/v2'
import { api } from '../lib/api.ts'
import { day, money } from '../lib/format.ts'
import OrderCard from '../components/OrderCard.tsx'
import type { OrderDetail, OrderSummary } from '../lib/types.ts'

export default function Orders() {
  const [orders, setOrders] = useState<OrderSummary[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<OrderSummary[]>('/orders').then(setOrders, (e) => setError(e.message))
  }, [])

  useEffect(() => {
    if (selectedId === null) return
    api<OrderDetail>(`/orders/${selectedId}`).then(setOrder, (e) => setError(e.message))
  }, [selectedId])

  // One-way app -> agent context: the agent can answer "what order am I looking at?" without a tool call.
  useAgentContext({
    description: 'The order the support agent currently has open on the Orders page',
    value: selectedId !== null && order?.id === selectedId ? { ...order } : 'No order is selected',
  })

  if (error) return <p className="error">Failed to load: {error}</p>

  return (
    <div className="orders">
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
        </tbody>
      </table>

      <aside>
        {order && order.id === selectedId ? <OrderCard order={order} /> : <p className="muted">Select an order.</p>}
      </aside>
    </div>
  )
}
