import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type pg from "pg";
import { createSchema } from "./db.js";
import { memoryPool } from "./memory-pool.js";
import { ApiError, getOrder, issueRefund, listOrders, type RefundInput } from "./orders.js";
import { seed } from "./seed.js";

let db: pg.Pool;
beforeEach(async () => {
  db = memoryPool();
  await createSchema(db);
  await seed(db);
});

const refund = (amount_cents: number): RefundInput => ({ amount_cents, reason: "Damaged", method: "original_payment", created_by: "alice" });
const codeOf = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ApiError) return e.code;
    throw e;
  }
  return "no_error";
};

describe("orders", () => {
  it("computes totals from items and filters by status", async () => {
    assert.equal((await getOrder(db, 1002))!.total_cents, 10100);
    assert.deepEqual((await listOrders(db, { status: "shipped" })).map((o) => o.id), [1006]);
  });
  it("searches customer name and notes, combined with status", async () => {
    assert.deepEqual((await listOrders(db, { q: "damaged" })).map((o) => o.id), [1012, 1003]);
    assert.deepEqual((await listOrders(db, { q: "elena" })).map((o) => o.id), [1003]);
    assert.deepEqual(await listOrders(db, { q: "damaged", status: "shipped" }), []);
  });
});

describe("refund eligibility", () => {
  it("allows a delivered order inside the window", async () => {
    assert.equal((await getOrder(db, 1003))!.refund_eligibility.eligible, true);
    assert.equal((await getOrder(db, 1008))!.refund_eligibility.eligible, true); // day 29
  });
  it("rejects outside the window, not delivered, and already refunded", async () => {
    for (const id of [1004, 1009, 1006, 1007, 1005]) {
      assert.equal((await getOrder(db, id))!.refund_eligibility.eligible, false, `order ${id}`);
    }
  });
});

describe("issueRefund", () => {
  it("records the refund and marks the order refunded", async () => {
    const order = await issueRefund(db, 1003, refund(7450));
    assert.equal(order.status, "refunded");
    assert.equal(order.refund?.amount_cents, 7450);
    assert.equal(order.refund?.created_by, "alice");
  });
  it("blocks a double refund", async () => {
    await issueRefund(db, 1003, refund(1000));
    assert.equal(await codeOf(() => issueRefund(db, 1003, refund(1000))), "not_refundable");
  });
  it("blocks expired, undelivered and previously refunded orders", async () => {
    for (const id of [1004, 1006, 1005]) assert.equal(await codeOf(() => issueRefund(db, id, refund(100))), "not_refundable");
  });
  it("rejects zero, negative and over-total amounts", async () => {
    for (const amount of [0, -5, 7451]) assert.equal(await codeOf(() => issueRefund(db, 1003, refund(amount))), "invalid_amount");
  });
  it("404s on an unknown order and leaves no refund behind on failure", async () => {
    assert.equal(await codeOf(() => issueRefund(db, 9999, refund(100))), "not_found");
    await codeOf(() => issueRefund(db, 1003, refund(999999)));
    assert.equal((await getOrder(db, 1003))!.refund, null);
  });
});
