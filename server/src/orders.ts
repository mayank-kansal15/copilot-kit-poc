import type pg from "pg";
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

// An order's total is the sum of its items; an order without items has a NULL total.
const COLUMNS = "o.id, o.customer_name, o.status, o.notes, o.delivered_at";
const selectOrders = (where: string, extraColumns = "") =>
  `SELECT ${COLUMNS}${extraColumns}, SUM(i.qty * i.unit_price_cents)::int AS total_cents
   FROM orders o LEFT JOIN order_items i ON i.order_id = o.id
   ${where} GROUP BY ${COLUMNS}${extraColumns} ORDER BY o.id DESC`;

export interface OrderFilter {
  status?: OrderStatus;
  q?: string; // matches customer name or notes
}

export async function listOrders(db: Db, { status, q }: OrderFilter = {}): Promise<OrderSummary[]> {
  const conditions: string[] = [];
  const params: string[] = [];
  if (status) {
    params.push(status);
    conditions.push(`o.status = $${params.length}`);
  }
  if (q) {
    params.push(`%${q}%`);
    conditions.push(`(o.customer_name ILIKE $${params.length} OR o.notes ILIKE $${params.length})`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const { rows } = await db.query<OrderSummary>(selectOrders(where), params);
  return rows;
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

export async function getOrder(db: Db, id: number, now = new Date()): Promise<OrderDetail | undefined> {
  const {
    rows: [order],
  } = await db.query<OrderSummary & { customer_email: string; created_at: string }>(
    selectOrders("WHERE o.id = $1", ", o.customer_email, o.created_at"),
    [id],
  );
  if (!order) return undefined;

  const { rows: items } = await db.query<OrderItem>("SELECT name, qty, unit_price_cents FROM order_items WHERE order_id = $1 ORDER BY id", [id]);
  const {
    rows: [refund = null],
  } = await db.query<Refund>("SELECT amount_cents, reason, method, created_by, created_at FROM refunds WHERE order_id = $1", [id]);

  return { ...order, items, refund, refund_eligibility: refundEligibility(order, refund, now) };
}

export interface RefundInput {
  amount_cents: number;
  reason: string;
  method: RefundMethod;
  created_by: string;
}

export async function issueRefund(pool: pg.Pool, orderId: number, input: RefundInput, now = new Date()): Promise<OrderDetail> {
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    // Lock the order so two concurrent refunds of it run one after the other.
    await tx.query("SELECT 1 FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    const order = await getOrder(tx, orderId, now);
    if (!order) throw new ApiError(404, "not_found", `Order ${orderId} not found.`);
    if (!order.refund_eligibility.eligible) throw new ApiError(409, "not_refundable", order.refund_eligibility.message);
    if (input.amount_cents <= 0 || input.amount_cents > order.total_cents) {
      throw new ApiError(422, "invalid_amount", `Amount must be between 1 and ${order.total_cents} cents.`);
    }

    await tx.query(
      "INSERT INTO refunds (order_id, amount_cents, reason, method, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
      [orderId, input.amount_cents, input.reason, input.method, input.created_by, now],
    );
    await tx.query("UPDATE orders SET status = 'refunded' WHERE id = $1", [orderId]);
    const refunded = (await getOrder(tx, orderId, now))!;
    await tx.query("COMMIT");
    return refunded;
  } catch (error) {
    await tx.query("ROLLBACK");
    throw error;
  } finally {
    tx.release();
  }
}
