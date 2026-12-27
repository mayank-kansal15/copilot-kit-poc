import Database from "better-sqlite3";

export type Db = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS orders (
  id             INTEGER PRIMARY KEY,
  customer_name  TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('processing','shipped','delivered','refunded')),
  notes          TEXT,
  created_at     TEXT NOT NULL,
  delivered_at   TEXT
);
CREATE TABLE IF NOT EXISTS order_items (
  id               INTEGER PRIMARY KEY,
  order_id         INTEGER NOT NULL REFERENCES orders(id),
  name             TEXT NOT NULL,
  qty              INTEGER NOT NULL,
  unit_price_cents INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS refunds (
  id           INTEGER PRIMARY KEY,
  order_id     INTEGER NOT NULL UNIQUE REFERENCES orders(id),
  amount_cents INTEGER NOT NULL,
  reason       TEXT NOT NULL,
  method       TEXT NOT NULL CHECK (method IN ('original_payment','store_credit')),
  created_by   TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
`;

export function openDb(file: string): Db {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}
