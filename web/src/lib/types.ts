// Mirrors server/src/orders.ts (API response shapes).
export type OrderStatus = 'processing' | 'shipped' | 'delivered' | 'refunded'

export interface OrderSummary {
  id: number
  customer_name: string
  status: OrderStatus
  notes: string | null
  delivered_at: string | null
  total_cents: number
}

export interface OrderDetail extends OrderSummary {
  customer_email: string
  created_at: string
  items: { name: string; qty: number; unit_price_cents: number }[]
  refund: { amount_cents: number; reason: string; method: string; created_by: string; created_at: string } | null
  refund_eligibility: { eligible: boolean; deadline: string | null; message: string }
}

// Shared agent state (mirrors agent/src/state.ts). The agent and this UI read and write it.
export interface RefundCase {
  orderId: number
  status: 'working' | 'drafted' | 'ineligible' | 'error' | 'refunded' | 'cancelled'
  totalCents: number
  eligibility: { eligible: boolean; message: string } | null
  reason: string
  amountCents: number
  method: 'original_payment' | 'store_credit'
  steps: { label: string; done: boolean }[]
}
