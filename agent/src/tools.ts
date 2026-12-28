import type { RunnableConfig } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import { z } from "zod";

const ORDERS_API = process.env.ORDERS_API_URL ?? "http://localhost:4000/api";

// The runtime forwards the browser's x-* headers; LangGraph exposes them in config.configurable.
// Calling the Orders API with the same user keeps auth and audit (created_by) per support agent.
export async function ordersApi(path: string, config: RunnableConfig, body?: unknown): Promise<string> {
  const user = config.configurable?.["x-demo-user"];
  if (!user) return JSON.stringify({ error: "unauthenticated", message: "No x-demo-user on the request." });
  const res = await fetch(`${ORDERS_API}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-demo-user": user, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // Errors (404, 409 ...) are returned as tool output so the model can explain them instead of crashing the run.
  return JSON.stringify(await res.json());
}

// The API calls the text filter `q`.
function definedOnly({ status, query }: { status?: string; query?: string }) {
  const params: Record<string, string> = {};
  if (status) params.status = status;
  if (query) params.q = query;
  return params;
}

const statusSchema = z.enum(["processing", "shipped", "delivered", "refunded"]);

export const getOrder = tool(
  (input, config) => ordersApi(`/orders/${input.order_id}`, config),
  {
    name: "get_order",
    description: "Look up one order by id: items, total, delivery date, notes, refund status and refund eligibility.",
    schema: z.object({ order_id: z.number().int().describe("Order id, e.g. 1003") }),
  },
);

export const listOrders = tool(
  (input, config) => ordersApi(`/orders?${new URLSearchParams(definedOnly(input))}`, config),
  {
    name: "list_orders",
    description:
      "List orders, newest first, to answer questions in chat. Optional filters: status, and query (matches customer name or notes, e.g. 'damaged'). Returns summaries without items.",
    schema: z.object({ status: statusSchema.optional(), query: z.string().optional() }),
  },
);

export const backendTools = [getOrder, listOrders];
