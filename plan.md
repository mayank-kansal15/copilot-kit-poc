# Plan: CopilotKit POC – Order-Support Refund Copilot

## Context
[CopilotKit-Tutorial.md](../../projects/talentica/copilot-kit-poc/CopilotKit-Tutorial.md) describes CopilotKit's concepts. The repo is empty apart from that file, so this POC builds the tutorial's worked example (section 5) end to end. Each phase adds one CopilotKit feature, so we learn them in order and can see where each one lives in code.

**Decisions made:** refund-copilot scenario · LangGraph **TypeScript** · OpenAI `gpt-4o` · Intelligence replaced by free substitutes, plus an optional final phase for the real thing.
**Stack (confirmed):** Vite + React (TS) frontend · Node + Express backend · SQLite via `better-sqlite3` with seeded orders · npm workspaces (pnpm not installed; Node 22 is installed).

## Architecture (mirrors tutorial section 5)
```
web/     Vite React: Orders UI, CopilotKit React hooks and components (:5173)
server/  Node + Express: CopilotKit Runtime (/api/copilotkit), demo auth, Orders API (/api/orders/*), SQLite (:4000)
agent/   LangGraph TS graph served by `langgraphjs dev` (:8123); tools call the Orders API over HTTP
```
`Browser (hooks) ⇄ server /api/copilotkit (Runtime + auth) ⇄ agent :8123 (AG-UI) ⇄ OpenAI` and `agent tools → server /api/orders/* → SQLite`.
The agent only touches data through the Orders API, as in the tutorial diagram. Vite proxies `/api` to `:4000`, so there are no CORS issues.

## Feature → phase map
| Tutorial feature | Phase | Where it shows up in the demo |
|---|---|---|
| Chat UI (prebuilt) | 1 | `CopilotSidebar` on the Orders page |
| Runtime, AG-UI, auth | 1 | `/api/copilotkit` route, demo-user check |
| Readable context | 2 | Selected order and filters exposed to the agent |
| Backend tools + backend tool rendering | 3 | `get_order`, `list_orders` render an `OrderCard` in chat |
| Frontend tools | 4 | Agent filters or opens an order in the UI |
| Shared state (both ways) | 5 | Editable **Refund Case** panel the agent and user co-edit |
| Live mid-node state streaming | 5 | Step progress ("Checking order…") |
| Human-in-the-loop | 6 | `interrupt()` approval card, plus one `useHumanInTheLoop` example |
| Persistence (substitute for Intelligence threads) | 7 | `SqliteSaver` checkpointer, thread restored on reload |
| Memory (substitute for Intelligence memories) | 7 | `memories` table, recalled into the system prompt |
| Headless UI | 8 | Custom chat built on `useAgent` |
| Real Intelligence | 9 (optional) | `intelligence` + `identifyUser` in runtime |
| Channels (Slack/Teams) | out of scope | Documented only |

## Phases (each ends in a runnable, verifiable state)

**Phase 0 – Verify current APIs.** CopilotKit v1 vs v2 APIs differ (v2 uses `useAgent`, `useFrontendTool`, `useHumanInTheLoop`, `useInterrupt`, `useAgentContext`; v1's `useCopilotAction`/`useCoAgent` are being replaced). Before coding, read the [LangGraph TS docs](https://docs.copilotkit.ai/langgraph-typescript) and the [hook guide](https://docs.copilotkit.ai/langgraph-python/concepts/which-hook). Pin exact package versions. Check the TS equivalent of `copilotkit_emit_state` in `@copilotkit/sdk-js/langgraph`. Confirm the Express mounting helper for the Runtime (v2 is Hono-based, so there may be an Express adapter or a `fetch` handler bridge), since the docs' examples mostly use Next.js.

**Phase 1 – Skeleton and chat.**
- Scaffold `web/` (Vite React TS), `server/` (Express TS, run with `tsx`) and `agent/` (`langgraph.json`, `src/graph.ts`). Root npm workspaces.
- Agent: minimal `StateGraph` on `CopilotKitState`-equivalent annotation, using `ChatOpenAI`.
- Runtime endpoint `server/src/copilotkit.ts` mounted at `/api/copilotkit`, using `CopilotRuntime` + `LangGraphAgent` (`deploymentUrl: http://localhost:8123`, `graphId: refund_agent`). An `x-demo-user` header is checked in Express middleware (two fake support agents).
- `CopilotKit` provider + `CopilotSidebar` in `web/src/main.tsx`, with `runtimeUrl="/api/copilotkit"`.
- Root `.env.example` (`OPENAI_API_KEY=`), plus a root `npm run dev` that starts all three services (`concurrently`). **Pause here and ask the user to add the key to `.env`** before the first chat test.

**Phase 2 – Orders data and readable context.**
- `server/src/db.ts`: SQLite schema `orders`, `order_items`, `refunds`, `memories`; `seed.ts` with about 12 realistic orders (delivered, damaged, already refunded, outside return window).
- `server/src/orders.ts` (Express router): `GET /orders`, `GET /orders/:id`, `POST /orders/:id/refund` (enforces business rules: 30-day window, no double refund, amount ≤ paid).
- Orders list/detail UI. Expose the selected order via `useAgentContext`.
- Verify: ask "what order am I looking at?" and the agent answers from context, not a tool.

**Phase 3 – Backend tools and tool rendering.**
- `agent/src/tools.ts`: `get_order`, `list_orders`, `issue_refund` (fetch the Orders API). Bind them in the model node and add a `ToolNode` loop.
- Render `get_order` results as an `OrderCard` in chat via tool-call rendering (`useRenderToolCall`).
- Verify: "show order #1003" renders a card.

**Phase 4 – Frontend tools.**
- `useFrontendTool`: `filter_orders({status})` and `open_order({id})`.
- Verify: "show me all damaged orders" changes the table.

**Phase 5 – Shared state (core of the demo).**
- State schema (agent and `web/lib/types.ts`): `refundCase { orderId, items[], reason, amount, method, status, steps[] }`.
- `RefundCasePanel` bound to `useAgent().agent.state`; edits call `agent.setState`.
- Agent nodes: `lookup → assess_eligibility → draft_case`. Long nodes call the TS emit-state helper so steps stream live.
- Agent→UI: "Start a refund for 1003, item damaged" fills the panel live. UI→agent: user edits the amount, then "submit" respects the edited value.
- Dev-only **State Inspector** panel showing raw `agent.state` JSON, so the sync is visible.
- Caveat to honour: keep state JSON-only, with no secrets.

**Phase 6 – Human-in-the-loop.**
- Refund approval: a `request_approval` node calls LangGraph `interrupt({orderId, amount, reason})`. The UI renders an `ApprovalCard` with `useInterrupt`. Approve resumes into `issue_refund`; reject routes to a "cancelled" end state.
- Second flavour for contrast: `useHumanInTheLoop` for the LLM-initiated tool `choose_refund_method` (original payment, store credit). A short README note explains when to use which.
- Verify: after approve, the Orders page refreshes (invalidate the list) and the chat says "Refund issued"; the `refunds` table has a row.

**Phase 7 – Persistence and memory (free Intelligence substitutes).**
- `SqliteSaver` checkpointer on the agent, with a stable `threadId` per demo user stored in `localStorage`. Reload restores the chat, the Approval card state and the refund case.
- Memory: `save_memory` / `recall_memories` tools over the `memories` table, keyed by user. Recalled facts are injected at the start of the graph ("always email me confirmations").
- Verify: reload mid-flow, then start a new thread and see the preference applied.

**Phase 8 – Headless UI.** Replace the sidebar on one route (`/headless`) with a custom chat built on `useAgent` (messages, input, running state), still rendering the same cards. Shows what is possible beyond the prebuilt components.

**Phase 9 (optional) – Real Intelligence.** Needs a CopilotKit key. Run `npx copilotkit@latest login` and `project select`, then add `intelligence` and `identifyUser` to the runtime config. Compare with Phase 7. Skip if no license.

## Critical files
- `agent/src/graph.ts`, `agent/src/tools.ts`, `agent/src/state.ts`, `agent/langgraph.json`
- `server/src/{index,copilotkit,orders,db,seed}.ts`
- `web/src/pages/Orders.tsx`, `web/src/components/{OrderCard,RefundCasePanel,ApprovalCard,StateInspector}.tsx`, `web/src/lib/types.ts`
- `README.md`: run steps and a feature → file map (so the POC doubles as learning material)

## Verification (end to end)
1. `npm run dev` brings up web (:5173), server (:4000) and agent (:8123) with no errors.
2. Run the scripted demo, which is the tutorial's example: open the Orders page → ask "Refund order #1003, item arrived damaged" → watch the steps stream, the refund case panel fill live, and the `OrderCard` render → edit the amount in the panel → approve on the card → the order shows Refunded and the DB row exists.
3. Negative paths: an order outside the 30-day window, a double refund, and rejecting the approval each end cleanly.
4. Reload mid-flow: state restored. New thread: the memory preference is applied.
5. Add a few unit tests for the refund business rules in the Orders API. Do manual UI verification for the rest. I won't add a full e2e suite unless you want one.

## Decisions and open items
- **Model (confirmed):** OpenAI `gpt-4o`, set in one place in `agent/src/graph.ts`.
- **API key:** I'll create `.env.example` and leave `OPENAI_API_KEY` blank. When we reach the first step that calls the LLM (end of Phase 1), I'll ask you to add the key to `.env`. I won't read or write the key myself, and `.env` stays gitignored.
- Open: whether you have a CopilotKit Intelligence key (decides if Phase 9 is worth doing). I'll ask again when we get there.
