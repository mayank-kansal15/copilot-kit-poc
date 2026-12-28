import { day, money } from '../lib/format.ts'
import type { OrderDetail, OrderSummary } from '../lib/types.ts'

const isDetail = (o: OrderSummary | OrderDetail): o is OrderDetail => 'items' in o

// Used for the detail panel and for tool results rendered in chat. A summary renders the compact form.
export default function OrderCard({ order }: { order: OrderSummary | OrderDetail }) {
  return (
    <div className="order-card">
      <div className="order-card-head">
        <strong>Order #{order.id}</strong>
        <span className={`badge ${order.status}`}>{order.status}</span>
      </div>
      <div>{order.customer_name} · {money(order.total_cents)}</div>
      {order.notes && <p className="note">{order.notes}</p>}
      {isDetail(order) && <OrderDetails order={order} />}
    </div>
  )
}

function OrderDetails({ order }: { order: OrderDetail }) {
  const { refund_eligibility: elig, refund } = order
  return (
    <>
      <div className="muted">{order.customer_email}</div>
      <ul>
        {order.items.map((i) => (
          <li key={i.name}><span>{i.qty} × {i.name}</span><span>{money(i.qty * i.unit_price_cents)}</span></li>
        ))}
      </ul>
      <p className={elig.eligible ? 'ok' : 'muted'}>
        {elig.message}{elig.eligible && ` Deadline: ${day(elig.deadline)}.`}
      </p>
      {refund && (
        <p className="muted">
          Refunded {money(refund.amount_cents)} to {refund.method.replace('_', ' ')} by {refund.created_by} on {day(refund.created_at)}.
        </p>
      )}
    </>
  )
}
