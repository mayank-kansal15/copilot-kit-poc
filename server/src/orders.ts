import type { Db } from "./db.js";

export const REFUND_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

export type OrderStatus = "processing" | "shipped" | "delivered" | "refunded";
export type RefundMethod = "original_payment" | "store_credit";

export interface OrderSummary {
  id: number;
  customer_name: string;
  status: OrderStatus;
  notes: string | null;
  delivered_at: string | null;
  total_cents: number;
}
export interface OrderItem {
  name: string;
  qty: number;
  unit_price_cents: number;
}
export interface Refund {
  amount_cents: number;
  reason: string;
  method: RefundMethod;
  created_by: string;
  created_at: string;
}
export interface Eligibility {
  eligible: boolean;
  deadline: string | null;
  message: string;
}
export interface OrderDetail extends OrderSummary {
  customer_email: string;
  created_at: string;
  items: OrderItem[];
  refund: Refund | null;
  refund_eligibility: Eligibility;
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const TOTAL = "(SELECT SUM(qty * unit_price_cents) FROM order_items WHERE order_id = o.id)";
const SUMMARY = `o.id, o.customer_name, o.status, o.notes, o.delivered_at, ${TOTAL} AS total_cents`;

export interface OrderFilter {
  status?: OrderStatus;
  q?: string; // matches customer name or notes
}

export function listOrders(db: Db, { status, q }: OrderFilter = {}): OrderSummary[] {
  const conditions: string[] = [];
  const params: string[] = [];
  if (status) {
    conditions.push("o.status = ?");
    params.push(status);
  }
  if (q) {
    conditions.push("(o.customer_name LIKE ? OR o.notes LIKE ?)");
    params.push(`%${q}%`, `%${q}%`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  return db.prepare(`SELECT ${SUMMARY} FROM orders o ${where} ORDER BY o.id DESC`).all(...params) as OrderSummary[];
}

export function refundEligibility(order: OrderSummary, refund: Refund | null, now = new Date()): Eligibility {
  if (refund) return { eligible: false, deadline: null, message: "Order has already been refunded." };
  if (order.status !== "delivered" || !order.delivered_at) {
    return { eligible: false, deadline: null, message: `Order is ${order.status}, only delivered orders can be refunded.` };
  }
  const deadline = new Date(new Date(order.delivered_at).getTime() + REFUND_WINDOW_DAYS * DAY_MS);
  if (now > deadline) {
    return { eligible: false, deadline: deadline.toISOString(), message: `Refund window of ${REFUND_WINDOW_DAYS} days has expired.` };
  }
  return { eligible: true, deadline: deadline.toISOString(), message: "Eligible for refund." };
}

export function getOrder(db: Db, id: number, now = new Date()): OrderDetail | undefined {
  const order = db
    .prepare(`SELECT ${SUMMARY}, o.customer_email, o.created_at FROM orders o WHERE o.id = ?`)
    .get(id) as (OrderSummary & { customer_email: string; created_at: string }) | undefined;
  if (!order) return undefined;

  const items = db.prepare("SELECT name, qty, unit_price_cents FROM order_items WHERE order_id = ?").all(id) as OrderItem[];
  const refund = (db
    .prepare("SELECT amount_cents, reason, method, created_by, created_at FROM refunds WHERE order_id = ?")
    .get(id) ?? null) as Refund | null;

  return { ...order, items, refund, refund_eligibility: refundEligibility(order, refund, now) };
}

export interface RefundInput {
  amount_cents: number;
  reason: string;
  method: RefundMethod;
  created_by: string;
}

export function issueRefund(db: Db, orderId: number, input: RefundInput, now = new Date()): OrderDetail {
  return db.transaction(() => {
    const order = getOrder(db, orderId, now);
    if (!order) throw new ApiError(404, "not_found", `Order ${orderId} not found.`);
    if (!order.refund_eligibility.eligible) throw new ApiError(409, "not_refundable", order.refund_eligibility.message);
    if (input.amount_cents <= 0 || input.amount_cents > order.total_cents) {
      throw new ApiError(422, "invalid_amount", `Amount must be between 1 and ${order.total_cents} cents.`);
    }

    db.prepare(
      "INSERT INTO refunds (order_id, amount_cents, reason, method, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(orderId, input.amount_cents, input.reason, input.method, input.created_by, now.toISOString());
    db.prepare("UPDATE orders SET status = 'refunded' WHERE id = ?").run(orderId);

    return getOrder(db, orderId, now)!;
  })();
}
