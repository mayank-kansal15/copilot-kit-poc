import express, { type ErrorRequestHandler } from "express";
import { z } from "zod";
import type pg from "pg";
import { ApiError, getOrder, issueRefund, listOrders } from "./orders.js";

const statusSchema = z.enum(["processing", "shipped", "delivered", "refunded"]);
const refundSchema = z.object({
  amount_cents: z.number().int(),
  reason: z.string().min(1),
  method: z.enum(["original_payment", "store_credit"]),
});

const orderId = (raw: string) => {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new ApiError(400, "bad_request", "Order id must be an integer.");
  return id;
};

export function ordersRouter(db: pg.Pool) {
  const router = express.Router();
  router.use(express.json()); // scoped here: the CopilotKit handler must read its own body

  router.get("/", async (req, res) => {
    const filter = z.object({ status: statusSchema.optional(), q: z.string().optional() }).parse(req.query);
    res.json(await listOrders(db, filter));
  });

  router.get("/:id", async (req, res) => {
    const order = await getOrder(db, orderId(req.params.id));
    if (!order) throw new ApiError(404, "not_found", `Order ${req.params.id} not found.`);
    res.json(order);
  });

  router.post("/:id/refund", async (req, res) => {
    const input = refundSchema.parse(req.body);
    const created_by = req.header("x-demo-user")!; // set by requireDemoUser
    res.status(201).json(await issueRefund(db, orderId(req.params.id), { ...input, created_by }));
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ApiError) return void res.status(err.status).json({ error: err.code, message: err.message });
    if (err instanceof z.ZodError) return void res.status(400).json({ error: "bad_request", message: err.message });
    console.error(err);
    res.status(500).json({ error: "internal", message: "Internal server error." });
  };
  router.use(onError);

  return router;
}
