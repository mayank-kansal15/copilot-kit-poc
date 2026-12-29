# CopilotKit Demo Guide: feature → code → how to test

Maps each feature in [CopilotKit-Tutorial.md](CopilotKit-Tutorial.md) to where it lives in this app and how to see it work. The app is the tutorial's order-support refund copilot (phases 1–8 of [plan.md](plan.md)).

## 1. Run it

```bash
cp .env.example .env        # put OPENAI_API_KEY in .env, and check DATABASE_URL
createdb copilotkit_poc     # once, on your local Postgres (the schemas and tables are created on startup)
npm install
npm run dev                 # web :5173, server :4000, agent :8123
```

Open http://localhost:5173. Chat is the sidebar on the right. LLM replies vary a little between runs; the UI behaviour should not.

| Process | Port | What it is |
|---|---|---|
| `web/` | 5173 | Vite React app: Orders page, CopilotKit hooks and components |
| `server/` | 4000 | Express: CopilotKit **Runtime** (`/api/copilotkit`), demo auth, Orders API, Postgres schemas `orders` and `chat` |
| `agent/` | 8123 | LangGraph TS graph, served over the LangGraph API (AG-UI), Postgres schema `agent` |

Flow: `Browser ⇄ server /api/copilotkit (Runtime + auth) ⇄ agent :8123 ⇄ OpenAI`, and `agent tools → server /api/orders/* → Postgres`.

### Where data is stored

One local Postgres database, `copilotkit_poc`, set by `DATABASE_URL` in the root `.env`. Each process creates its own schema and tables on startup: `orders` and `chat` (server), `agent` (agent).

| Data | Location | Written by | Notes |
|---|---|---|---|
| Orders, items, refunds | schema `orders`: tables `orders`, `order_items`, `refunds` | Orders API in [server/](server/src/orders.ts); seeded by [seed.ts](server/src/seed.ts) | The source of truth for business data. The agent only reaches it through the API. |
| Chat history as the UI renders it | schema `chat`: tables `threads`, `runs` | [postgres-runner.ts](server/src/postgres-runner.ts), a custom `AgentRunner` | Stored AG-UI event history, replayed on reload. `threads.owner_id` ties a thread to alice or bob, and `current_run_id` is the run lock. |
| Agent conversation state: messages, `refundCase`, pending approval | schema `agent`: tables `checkpoints`, `checkpoint_writes`, `checkpoint_blobs` | LangGraph `PostgresSaver` | This is the shared state. There is no separate store for it. |
| Thread registry | schema `agent`: table `threads` | [threads.ts](agent/src/threads.ts) | Which thread ids exist. |
| Long-term memory | schema `agent`: table `memories` (`user_id`, `fact`) | `save_memory` tool in [memory.ts](agent/src/memory.ts) | Per user, shared across threads. |
| Current user and current thread id | Browser `localStorage`: `demo-user`, `thread-<user>` | [user.ts](web/src/lib/user.ts) | "New conversation" writes a new thread id; old threads stay in the database. |
| Selected order, table filters | React state in the browser only | [Orders.tsx](web/src/pages/Orders.tsx) | Gone on reload. The agent sees them as context, not as stored data. |
| `OPENAI_API_KEY` | Root `.env` | You | Gitignored. |

Peek at any of it with `psql`, for example `psql copilotkit_poc -c "select * from orders.refunds;"`.

### Demo orders

| Order | Use it for |
|---|---|
| 1003 | Delivered 3 days ago, damaged: the happy path |
| 1012 | Two items, only the mouse is damaged: partial refund |
| 1001, 1002, 1010, 1011 | Delivered, eligible |
| 1004 (45 days), 1009 (31 days) | Outside the 30-day window |
| 1005 | Already refunded |
| 1006 (shipped), 1007 (processing) | Not delivered |

**Reset before a demo run** (every refund test changes the data):

```bash
npm run seed                                   # orders, items, refunds back to the original 12 orders (app can keep running)
psql copilotkit_poc -c "delete from agent.memories;" # forget saved preferences (needed for the feature 12 test)
```

Then click **New conversation** in the app, because an old thread still holds its previous refund case. For a full wipe, stop the app and run `psql copilotkit_poc -c "drop schema chat, agent cascade;"` (the tables are recreated on the next start).

## 2. Feature map

Tutorial names are v1 (`useCopilotReadable`, `useCopilotAction`). This app uses the current v2 API from `@copilotkit/react-core/v2`.

| # | Tutorial feature | v2 API used here | Main file |
|---|---|---|---|
| 1 | Chat UI (prebuilt) | `CopilotSidebar` | [App.tsx](web/src/App.tsx#L13-L25) |
| 2 | Runtime, AG-UI, auth | `CopilotRuntime`, `LangGraphAgent` | [copilotkit.ts](server/src/copilotkit.ts) |
| 3 | Readable context | `useAgentContext` | [Orders.tsx](web/src/pages/Orders.tsx#L46-L54) |
| 4 | Backend tools | LangGraph `tool()` + `ToolNode` | [tools.ts](agent/src/tools.ts) |
| 5 | Backend tool rendering (generative UI) | `useRenderTool` | [ChatToolRenderers.tsx](web/src/components/ChatToolRenderers.tsx) |
| 6 | Frontend tools | `useFrontendTool` | [Orders.tsx](web/src/pages/Orders.tsx#L56-L88) |
| 7 | Shared state, both ways | `useAgent` + `agent.setState` | [RefundCasePanel.tsx](web/src/components/RefundCasePanel.tsx) |
| 8 | Live mid-node state | `copilotkitEmitState` | [refund.ts](agent/src/refund.ts) |
| 9 | Human-in-the-loop (graph pauses) | `interrupt()` + `useInterrupt` | [ApprovalCard.tsx](web/src/components/ApprovalCard.tsx) |
| 10 | Human-in-the-loop (LLM asks) | `useHumanInTheLoop` | [RefundCasePanel.tsx](web/src/components/RefundCasePanel.tsx#L19-L44) |
| 11 | Persistent threads (Intelligence substitute) | `PostgresSaver` + custom Postgres runner | [server.ts](agent/src/server.ts), [copilotkit.ts](server/src/copilotkit.ts) |
| 12 | User memories (Intelligence substitute) | `memories` table, `recall` node | [memory.ts](agent/src/memory.ts) |
| 13 | Headless UI | `useAgent`, `useRenderToolCall` | [HeadlessChat.tsx](web/src/components/HeadlessChat.tsx) |
| – | Section 7: existing LangGraph agent | `CopilotKitStateAnnotation` | [state.ts](agent/src/state.ts) |

Not implemented: Channels (Slack/Teams), real Intelligence (Rich Threads, semantic memories, Automatic Learning, Analytics; plan phase 9, needs a license) and the Intelligence Inspector (`enableInspector={false}` in [main.tsx](web/src/main.tsx#L17)).

---

## 3. Features, one by one

### 1. Chat UI (prebuilt)
- **Code:** `<CopilotSidebar>` in [App.tsx](web/src/App.tsx#L16-L23), under `<CopilotKitProvider>` in [main.tsx](web/src/main.tsx#L12-L19) (`runtimeUrl="/api/copilotkit"`).
- **Test:** open the app and type "hi".
- **Expect:** a streamed reply in a ready-made chat with the custom title and placeholder, with no chat code of ours.

### 2. Runtime, AG-UI and auth
- **Code:**
  - [copilotkit.ts](server/src/copilotkit.ts): `CopilotRuntime` routes agent `refund_agent` to the LangGraph service (`LangGraphAgent`, `deploymentUrl :8123`). `identifyUser` takes the user from the header.
  - [index.ts](server/src/index.ts#L13-L15): `requireDemoUser` in [auth.ts](server/src/auth.ts) guards `/api`, so it guards the Runtime too.
  - [main.tsx](web/src/main.tsx#L15): the browser sends `x-demo-user`.
- **Test (auth):**
  ```bash
  curl -i localhost:4000/api/orders                              # 401
  curl -i -H 'x-demo-user: alice' localhost:4000/api/orders      # 200
  ```
  Also use the **Support agent** dropdown (alice/bob) in the header.
- **Test (AG-UI):** DevTools → Network, send a message, open the `/api/copilotkit/...` request, and read the Response/EventStream.
- **Expect:** a stream of AG-UI events (e.g. `RUN_STARTED`, `TEXT_MESSAGE_*`, `TOOL_CALL_*`, `STATE_SNAPSHOT`/`STATE_DELTA`, `RUN_FINISHED`). The user also reaches the agent's tools: the header is copied into `config.configurable` ([agent/server.ts](agent/src/server.ts#L38-L48)) and forwarded to the Orders API ([tools.ts](agent/src/tools.ts#L9-L19)), so refunds are recorded `created_by` alice or bob.

### 3. Readable context (app → agent, one way)
- **Code:** two `useAgentContext` calls in [Orders.tsx](web/src/pages/Orders.tsx#L46-L54): the open order and the table filters. The agent reads them from `state.copilotkit.context` in [graph.ts](agent/src/graph.ts#L32-L37) and puts them in the system prompt.
- **Test:** click order **#1003** in the table, then ask "What order am I looking at?"
- **Expect:** the agent names order 1003 and its details **without a tool card** (no lookup). Click a different row and ask again: the answer follows. Try also filtering to *delivered* and asking "what filter is on?"

### 4. Backend tools
- **Code:** `get_order`, `list_orders` in [tools.ts](agent/src/tools.ts#L31-L50). They call the Orders API over HTTP and run in a `ToolNode` loop ([graph.ts](agent/src/graph.ts#L66-L81)).
- **Test:** ask "What is the status of order 1007?" (or "list shipped orders").
- **Expect:** the answer matches the DB, with the tool call visible in the Network stream. The agent never reads the database directly.

### 5. Backend tool rendering (generative UI)
- **Code:** `useRenderTool` for `get_order` and `list_orders` in [ChatToolRenderers.tsx](web/src/components/ChatToolRenderers.tsx), rendering [OrderCard.tsx](web/src/components/OrderCard.tsx) inside the chat.
- **Test:** ask "Show order 1003", then "List delivered orders".
- **Expect:** "Looking up order #1003…" while running, then an **Order card** (items, eligibility, deadline) in the chat instead of raw JSON. The list renders one compact card per order. Ask for order 9999 to see the error rendering.

### 6. Frontend tools (agent → UI actions)
- **Code:** `filter_orders` and `open_order` via `useFrontendTool` in [Orders.tsx](web/src/pages/Orders.tsx#L56-L88). The handlers run **in the browser**. The agent receives them through `state.copilotkit.actions` ([graph.ts](agent/src/graph.ts#L48)) and the graph ends its run on such a call so the browser can execute it ([graph.ts](agent/src/graph.ts#L59-L64)).
- **Test:** ask "Show me all damaged orders", then "Only refunded ones", then "Open order 1012", then "Clear the filters".
- **Expect:** the **table on the page changes** (damaged → 1003 and 1012; refunded → 1005) and the detail panel opens, with no data in the chat. Contrast with feature 5: "list delivered orders" answers in chat, "show delivered orders" changes the page.

### 7. Shared state, both ways
- **Code:**
  - Schema: `refundCase` in [state.ts](agent/src/state.ts#L18-L22) (mirrored in [types.ts](web/src/lib/types.ts#L21-L31)).
  - Agent writes it: nodes `lookup` and `draft` in [refund.ts](agent/src/refund.ts#L46-L118).
  - UI reads and writes it: `useAgent().agent.state` and `agent.setState` in [RefundCasePanel.tsx](web/src/components/RefundCasePanel.tsx#L14-L57).
  - The agent re-reads it every run: [graph.ts](agent/src/graph.ts#L41-L43).
- **Test A, agent → UI:** ask "Refund order 1003, item arrived damaged".
  **Expect:** the **Refund case** panel appears under the order card and fills in (amount $74.50, method, reason, status *drafted*). The chat only says one short sentence pointing at the panel.
- **Test B, UI → agent:** in the panel change the amount to `20.00` and click outside the field (edit commits on blur). Change Method or Reason too. Then say "submit it".
  **Expect:** the approval card (feature 9) shows **$20.00**, not the original amount. The agent used your edit without being told in text. Amounts above the order total are clamped.
- **Test C, inspect it:** expand **Shared agent state (debug)** ([StateInspector.tsx](web/src/components/StateInspector.tsx)) and repeat A and B.
  **Expect:** the raw `refundCase` JSON changes live, and your edits show up in it.
- **Edge:** the panel is read-only while the agent runs, and for non-drafted statuses.
- **Caveat from the tutorial:** state is JSON-only and visible to the browser, so no secrets in it.

### 8. Live mid-node state streaming
- **Code:** `copilotkitEmitState` inside the `lookup` node ([refund.ts](agent/src/refund.ts#L60-L61)) and the `draft` node ([refund.ts](agent/src/refund.ts#L90-L91)). The draft node also uses `copilotkitCustomizeConfig` to keep its internal LLM call out of the chat ([refund.ts](agent/src/refund.ts#L94-L95)).
- **Test:** keep the State Inspector open and ask "Refund order 1012, the mouse arrived damaged".
- **Expect:** the panel's step list updates **before the node finishes**: "… Looking up order #1012" → "✓ …" → "… Drafting refund" → all ✓ and status *drafted*. Without the emit calls the panel would jump straight to the final state. Order 1012 also shows the model drafting a **partial** refund (mouse only, $25.00); this depends on the model, so check the reason text.

### 9. Human-in-the-loop: `interrupt()` (the graph pauses)
- **Code:** node `approve` calls `interrupt({orderId, amountCents, method, reason})` ([refund.ts](agent/src/refund.ts#L130-L143)). The UI answers it with `useInterrupt` in [ApprovalCard.tsx](web/src/components/ApprovalCard.tsx#L19-L41). `issue` calls the refund API only after approval ([refund.ts](agent/src/refund.ts#L146-L167)).
- **Test, approve:** after a draft for 1003, say "Submit the refund".
  **Expect:** an **Approve refund?** card in the chat (amount, order, method, reason) and the run is paused. Click **Approve**: the panel turns *refunded*, order #1003 flips to **refunded** in the table and detail card without a page reload, and the chat says the refund was issued. Verify in the DB:
  ```bash
  psql copilotkit_poc -c "select order_id, amount_cents, method, created_by from orders.refunds order by id desc limit 3;"
  ```
- **Test, reject:** draft order 1011, "submit", click **Reject**.
  **Expect:** panel status *cancelled* ("Rejected by user"), order stays *delivered*, no new `refunds` row.
- **Negative paths (business rules in [orders.ts](server/src/orders.ts)):** ask for a refund on 1004 or 1009 (window expired), 1005 (already refunded), 1006 (not delivered), or on 1003 a second time after refunding. **Expect:** panel status *ineligible* with the reason, and no approval card. Rules are unit-tested with `npm test`.

### 10. Human-in-the-loop: `useHumanInTheLoop` (the LLM asks)
- **Code:** `choose_refund_method` in [RefundCasePanel.tsx](web/src/components/RefundCasePanel.tsx#L19-L44). It is a **client-side tool the model decides to call**. The run waits until `respond()` is called.
- **Difference from feature 9:** here the *model* chose to ask, and no graph node is involved. In feature 9 the *graph* always pauses at a fixed point. Use `interrupt()` for mandatory gates (approvals), `useHumanInTheLoop` for optional clarifications.
- **Test:** with a draft open, say "I want a different payout method" (without naming one).
  **Expect:** a "How should the refund be paid out?" card with **Original payment / Store credit**. Click one: the panel's Method select changes (shared state) and the agent confirms.

### 11. Persistence: threads survive reloads (substitute for Intelligence Rich Threads)
- **Code:**
  - Agent: `PostgresSaver` checkpointer in [agent/server.ts](agent/src/server.ts#L17-L21) (graph state, refund case, pending interrupts) and the thread table in [threads.ts](agent/src/threads.ts).
  - Runtime: `PostgresAgentRunner` ([copilotkit.ts](server/src/copilotkit.ts), [postgres-runner.ts](server/src/postgres-runner.ts)) replays what the UI rendered.
  - Browser: one stable `threadId` per user in `localStorage` ([user.ts](web/src/lib/user.ts#L11-L27)), passed to `CopilotSidebar` ([App.tsx](web/src/App.tsx#L17)).
- **Test:** draft a refund for 1003, say "submit", and **reload while the Approval card is showing**.
  **Expect:** chat history, Refund case panel and the pending Approval card all come back, and Approve still works. Restarting `npm run dev` should do the same, since state is in Postgres.
- **Also:** click **New conversation** (empty chat, new thread id). Switch **Support agent** to bob: bob has his own thread.

### 12. User memories (substitute for Intelligence Memories)
- **Code:** `save_memory` tool and `recall` node in [memory.ts](agent/src/memory.ts), table `memories` keyed by user. `recall` runs at the start of every turn ([graph.ts](agent/src/graph.ts#L67-L75)) and puts facts in state; they reach the system prompt ([graph.ts](agent/src/graph.ts#L38-L40)) and the draft step ([refund.ts](agent/src/refund.ts#L83-L85)). The UI shows them in [MemoriesPanel.tsx](web/src/components/MemoriesPanel.tsx).
- **Test (as alice):** say "Always use store credit for refunds, remember that." Click **New conversation**. Send "Refund order 1010, wrong color".
  **Expect:** a **Remembered about you** panel (appears after the first message of a thread), and the new draft defaults to **Store credit** without you asking. The fact is in the DB:
  ```bash
  psql copilotkit_poc -c "select * from agent.memories;"
  ```
- **Test (isolation):** switch to **bob** and draft a refund. **Expect:** no memory panel and the default method is original payment.
- **Difference from Intelligence:** all facts are loaded each turn (no semantic recall). That is fine for a handful of facts.

### 13. Headless UI
- **Code:** [HeadlessChat.tsx](web/src/components/HeadlessChat.tsx): `useAgent` (messages, `isRunning`, `addMessage`), `copilotkit.runAgent`, `useRenderToolCall` for the same order cards, and `useInterrupt({renderInChat: false})` to place the approval card ourselves ([ApprovalCard.tsx](web/src/components/ApprovalCard.tsx#L43-L46)). Route chosen in [App.tsx](web/src/App.tsx#L10-L11) and [L46-L53](web/src/App.tsx#L46-L53).
- **Test:** click **Headless chat** in the header (http://localhost:5173/headless), then repeat features 5, 7 and 9.
- **Expect:** a plain custom chat (no sidebar) with identical behaviour: order cards, the live Refund case panel and the approval card. It shares the same thread, so history carries over.

### Section 7 checklist: adapting a LangGraph agent
| Tutorial step | Where |
|---|---|
| State schema extends `CopilotKitState` | [state.ts](agent/src/state.ts#L18-L22) `CopilotKitStateAnnotation.spec` + `refundCase`, `memories` |
| Expose graph over AG-UI | [agent/server.ts](agent/src/server.ts) (LangGraph API embed server); Runtime side `LangGraphAgent` in [copilotkit.ts](server/src/copilotkit.ts#L10-L13) |
| Nodes read/write state | return `{ refundCase }` from nodes in [refund.ts](agent/src/refund.ts) |
| Optional: emit state mid-node | `copilotkitEmitState` |
| Optional: `interrupt()` | `approve` node |
| Optional: frontend actions bound to the LLM | `convertActionsToDynamicStructuredTools` in [graph.ts](agent/src/graph.ts#L48-L49) |

---

## 4. End-to-end script (the tutorial's section 5 example)

1. Open the app as **alice**. Click order #1003. *(context in, feature 3)*
2. "Refund order 1003, item arrived damaged." Watch the steps stream and the panel fill. *(8, 7)*
3. Edit the amount to `50.00`, click outside the field. *(7, UI → agent)*
4. "Submit the refund." The Approval card shows $50.00. *(9)*
5. Reload the page. Card and panel are restored. *(11)*
6. Approve. The table shows 1003 as refunded, and the chat confirms. Check `orders.refunds`. *(9, 2)*
7. Ask "show me all damaged orders". The table filters. *(6)*
8. Say "remember I want refund confirmations by email", click **New conversation**, and start another refund. The memory is applied. *(12)*

## 5. Troubleshooting
- Chat replies with an error or never answers: check `OPENAI_API_KEY` in the root `.env`, then restart `npm run dev`.
- 401 in the browser: the `x-demo-user` header is missing or not alice/bob (clear `localStorage` and reload).
- Panel or memories look stale: click **New conversation**, or see "Reset before a demo run" above.
- A test says "already refunded" or "not eligible" unexpectedly: an earlier run changed the order. Run `npm run seed`.
