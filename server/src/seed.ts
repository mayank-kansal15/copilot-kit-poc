import type pg from "pg";
import { databaseUrl, openDb } from "./db.js";

type Item = [name: string, qty: number, unitPriceCents: number];
interface SeedOrder {
  id: number;
  customer: string;
  status: "processing" | "shipped" | "delivered" | "refunded";
  deliveredDaysAgo?: number;
  notes?: string;
  items: Item[];
}

// Dates are relative to "now" so the 30-day refund window behaves the same whenever you seed.
const ORDERS: SeedOrder[] = [
  { id: 1001, customer: "Priya Sharma", status: "delivered", deliveredDaysAgo: 5, items: [["Wireless Headphones", 1, 12999]] },
  { id: 1002, customer: "Marcus Lee", status: "delivered", deliveredDaysAgo: 12, items: [["Coffee Grinder", 1, 8900], ["Filter Pack", 1, 1200]] },
  { id: 1003, customer: "Elena Rossi", status: "delivered", deliveredDaysAgo: 3, notes: "Customer reports item arrived damaged: 2 plates broken.", items: [["Ceramic Dinner Set", 1, 7450]] },
  { id: 1004, customer: "Tom Becker", status: "delivered", deliveredDaysAgo: 45, notes: "Wants a refund, size too small.", items: [["Running Shoes", 1, 11000]] },
  { id: 1005, customer: "Aisha Khan", status: "refunded", deliveredDaysAgo: 20, items: [["Bluetooth Speaker", 1, 5999]] },
  { id: 1006, customer: "Noah Wilson", status: "shipped", items: [["Yoga Mat", 1, 3500]] },
  { id: 1007, customer: "Sofia Garcia", status: "processing", items: [["Desk Lamp", 1, 4200]] },
  { id: 1008, customer: "Liam Murphy", status: "delivered", deliveredDaysAgo: 29, items: [["Backpack", 1, 6800]] },
  { id: 1009, customer: "Chen Wei", status: "delivered", deliveredDaysAgo: 31, items: [["Water Bottle", 2, 2400]] },
  { id: 1010, customer: "Olivia Brown", status: "delivered", deliveredDaysAgo: 8, notes: "Wrong color received.", items: [["Notebook Set", 3, 999], ["Gel Pen", 2, 450]] },
  { id: 1011, customer: "Ravi Patel", status: "delivered", deliveredDaysAgo: 2, items: [["Smart Watch", 1, 19900]] },
  { id: 1012, customer: "Hannah Müller", status: "delivered", deliveredDaysAgo: 14, notes: "Customer reports item arrived damaged: mouse scroll wheel broken.", items: [["Laptop Sleeve", 1, 2900], ["Wireless Mouse", 1, 2500]] },
];

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

export async function seed(pool: pg.Pool) {
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    for (const o of ORDERS) {
      const delivered = o.deliveredDaysAgo === undefined ? null : daysAgo(o.deliveredDaysAgo);
      const created = daysAgo((o.deliveredDaysAgo ?? 0) + 4);
      const email = `${o.customer.split(" ")[0].toLowerCase()}@example.com`;
      await tx.query(
        "INSERT INTO orders (id, customer_name, customer_email, status, notes, created_at, delivered_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [o.id, o.customer, email, o.status, o.notes ?? null, created, delivered],
      );
      for (const [name, qty, price] of o.items) {
        await tx.query("INSERT INTO order_items (order_id, name, qty, unit_price_cents) VALUES ($1, $2, $3, $4)", [o.id, name, qty, price]);
      }
      if (o.status === "refunded") {
        const total = o.items.reduce((sum, [, qty, price]) => sum + qty * price, 0);
        await tx.query(
          "INSERT INTO refunds (order_id, amount_cents, reason, method, created_by, created_at) VALUES ($1, $2, $3, 'original_payment', 'alice', $4)",
          [o.id, total, "Item not as described", daysAgo(o.deliveredDaysAgo! - 1)],
        );
      }
    }
    await tx.query("COMMIT");
  } catch (error) {
    await tx.query("ROLLBACK");
    throw error;
  } finally {
    tx.release();
  }
}

export async function seedIfEmpty(pool: pg.Pool) {
  const { rows } = await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM orders");
  if (rows[0].n === 0) await seed(pool);
}

// `npm run seed` wipes and reseeds the dev database.
if (import.meta.url === `file://${process.argv[1]}`) {
  const pool = await openDb(databaseUrl());
  await pool.query("DELETE FROM refunds; DELETE FROM order_items; DELETE FROM orders;");
  await seed(pool);
  await pool.end();
  console.log(`Seeded ${ORDERS.length} orders`);
}
