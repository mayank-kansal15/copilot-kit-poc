# CopilotKit Tutorial: Concepts, Architecture, Shared State and Intelligence

## Table of contents

1. [What is CopilotKit?](#1-what-is-copilotkit)
2. [When to use it](#2-when-to-use-it)
3. [Feature overview](#3-feature-overview)
4. [Is it frontend only? Where the backend fits](#4-is-it-frontend-only-where-the-backend-fits)
5. [Architecture and request flow (worked example)](#5-architecture-and-request-flow-worked-example)
6. [Shared state in depth](#6-shared-state-in-depth)
7. [Using shared state with an existing LangGraph agent](#7-using-shared-state-with-an-existing-langgraph-agent)
8. [CopilotKit Intelligence](#8-copilotkit-intelligence)
9. [Sources](#9-sources)

---

## 1. What is CopilotKit?

CopilotKit is an SDK for building full-stack agentic applications, generative UI, and chat apps. It is an open-source framework (MIT-licensed) for building AI features that are integrated into application state and UI, rather than isolated in a chat panel.

Its main stack is React/Next.js. It sits on **AG-UI**, an agent-user interaction protocol that connects your agent backend to the frontend.

## 2. When to use it

Use it when:

- You want an AI copilot or agent **inside your own app**, not a separate chatbot.
- The agent needs to **read and change app state** (spreadsheet, SaaS or dashboard copilots, form filling).
- You need **user approval before the agent acts** (for example refunds or edits).
- You already have an agent in LangGraph, CrewAI, Mastra or PydanticAI and need a frontend for it.
- You want one agent deployed across web, mobile and chat, or approvals in Slack or Teams.
- You have multi-step workflows that persist across sessions.

Skip it if you only need a simple Q&A chatbot, or your frontend is not a supported stack.

## 3. Feature overview

| Feature | Description |
|---|---|
| Chat UI | Prebuilt components (popup, sidebar) or fully headless |
| Generative UI | Agents create and update UI at runtime based on user intent and state |
| Backend tool rendering | Backend tool calls return UI components that render in the client |
| Shared state | Agents and UI components read and write one synchronized state layer |
| Human-in-the-loop | Agents pause to ask for input, confirmation, or edits |
| Hooks | `useAgent`, `useCopilotAction`, `useCopilotReadable` give the agent actions and context |
| Framework support | React/Next.js is GA. Angular, Vue and React Native are supported (Angular may require the Enterprise edition, per one third-party source) |
| Channels | Slack and Microsoft Teams |
| Intelligence (add-on) | Persistent threads, user memories, analytics, automatic learning (see section 8) |

## 4. Is it frontend only? Where the backend fits

CopilotKit is **frontend-centric**: its core job is the agent-to-UI layer. "Full-stack" means it covers the pipe between agent backend and UI, not the whole backend.

**Frontend (main part)**

- React components and hooks: chat UI, generative UI, `useAgent`, frontend tools.
- The UI and the agent share one state.

**Backend glue (thin part)**

- **CopilotKit Runtime:** a Node/TypeScript server endpoint (for example a Next.js API route). It receives requests from the UI, routes them to your agent, and streams events back over AG-UI. It is also where you add auth and middleware.
- **Agent adapters/SDKs:** connect agents built in LangGraph, CrewAI, Mastra, PydanticAI and similar (Python or TS). The agent can emit state updates and tool calls that the UI renders.
- **Backend tool rendering:** a server-side tool can return a UI component to render in the client.
- **CopilotKit Intelligence (add-on):** persistent threads, user memory and analytics.

**What it does not do**

- It does not provide the agent logic, orchestration, or LLM calling. You bring that (for example LangGraph).
- It is not a database or API backend.

## 5. Architecture and request flow (worked example)

**Example:** an order-support copilot in an e-commerce dashboard. A support agent is on the Orders page and types: "Refund order #123, item arrived damaged".

```mermaid
flowchart LR
  subgraph Browser["Browser: React app"]
    A1["Orders page<br/>(readable app state)"]
    A2["Chat UI<br/>(useAgent hook)"]
    A3["Approval card<br/>(generative UI)"]
  end
  subgraph Server["Next.js server"]
    B0["Auth"]
    B1["Runtime<br/>(CopilotKit, AG-UI)"]
  end
  subgraph Agent["Agent service (Python)"]
    C0["LLM API"]
    C1["Agent<br/>(LangGraph)"]
    C2["Tools<br/>(order lookup, refund)"]
  end
  D["Orders API<br/>(DB, payments)"]

  A2 <--> B1
  B0 --- B1
  B1 <--> C1
  C1 <--> C0
  C1 --> C2
  C2 <--> D
```

### Step-by-step flow

1. **Context in (browser):** The Orders page exposes the current order through `useCopilotReadable`. The Chat UI sends the message plus that context.
2. **Browser to runtime:** The request goes over HTTP to your Next.js `/api/copilotkit` route. Auth checks the session, and the Runtime routes the request to the right agent.
3. **Runtime to agent:** The Runtime forwards the request to the LangGraph agent over the AG-UI protocol.
4. **Agent reasons:** It calls the LLM, which decides to look up the order. The agent runs the `get_order` tool against the Orders API.
5. **Events stream back:** The agent streams progress, state updates and tool calls to the browser. The UI shows "Checking order..." live because the UI and the agent share state.
6. **Human-in-the-loop:** Before refunding, the agent pauses and emits a "request approval" tool call. The browser renders it as the Approval card (generative UI) showing amount, item and reason.
7. **User approves:** The click goes back through the Runtime and resumes the agent.
8. **Action and result:** The agent calls `issue_refund` on the Orders API, then streams the result. The Orders page refreshes and the chat says "Refund issued".

### Who owns what

| Layer | Owner | Role |
|---|---|---|
| Browser | CopilotKit React | Chat, shared state, generative UI |
| Runtime | CopilotKit Node | Transport, auth, agent routing |
| Agent and tools | You (LangGraph, etc.) | Logic, LLM calls, business actions |
| Orders API | You | Real data and side effects |

The Intelligence add-on is not shown in the diagram. It adds persistent threads and memory (section 8).

## 6. Shared state in depth

### What it means

The agent and the UI both read and write **one state object** (JSON). They do not pass messages back and forth to reconcile two copies of the truth.

- In the agent (for example LangGraph), this is the graph state.
- In the browser, it is `agent.state`, via `useAgent`.
- Every change on one side is synced to the other over AG-UI. The agent sends a full snapshot, then small JSON-patch deltas. The UI sends its edits back with `agent.setState`.

Plain chat only exchanges text, so the agent cannot see what you edited. With shared state, both sides always see the same object.

### Example: a trip-planner copilot

Shared state:

```json
{
  "trip": {
    "destination": "Goa",
    "days": [
      { "day": 1, "plan": ["Beach", "Seafood dinner"] },
      { "day": 2, "plan": [] }
    ]
  },
  "status": "idle"
}
```

**Agent to UI:** You say "Plan day 2". The agent sets `status: "planning"`, then fills `days[1].plan` step by step. The UI is bound to that state, so you watch the itinerary appear live instead of waiting for a final chat message.

**UI to agent:** You manually delete "Beach" from day 1 in the UI. That calls `setState`, and the agent's state changes too. If you then say "add something similar to day 2", the agent already knows what is on the plan, with no need to describe it in text.

```tsx
const { agent } = useAgent({ agentId: "trip_agent" });

// read: re-renders as the agent updates it
agent.state.trip.days.map(d => <DayCard key={d.day} {...d} />);

// write: user edit flows to the agent
agent.setState({ ...agent.state, trip: editedTrip });
```

### Shared state vs `useCopilotReadable`

| | Readable | Shared state |
|---|---|---|
| Direction | App to agent (one way) | Both ways |
| Agent can modify it | No | Yes |
| Use for | Context ("current order is #123") | Working data both edit (itinerary, doc, form, plan) |

### When to use it

Use it when the agent and user **co-edit the same artifact**: documents, spreadsheets, forms, plans, progress or status display. It is unnecessary for simple Q&A.

## 7. Using shared state with an existing LangGraph agent

Usually only small changes are needed. You do not rewrite the agent. Your graph state already is the shared state.

### Required changes

1. **State schema:** Your graph state needs the fields the UI will read and write (for example `trip`, `status`). Extend CopilotKit's `CopilotKitState` so it also carries the messages and the frontend's context and actions.

   ```python
   from copilotkit import CopilotKitState

   class AgentState(CopilotKitState):
       trip: dict
       status: str
   ```

2. **Expose the graph over AG-UI:** Wrap your compiled graph in CopilotKit's LangGraph adapter and serve it via FastAPI. Alternatively, register it with the Runtime if you use LangGraph Platform.
3. **Nodes read and write state as usual:** Return `{"trip": ..., "status": "planning"}` from a node. The change syncs to the UI automatically.

### Optional changes

- **Live mid-node updates:** By default, state syncs when a node finishes. To stream progress inside a long node, call `copilotkit_emit_state(config, state)`.
- **Human-in-the-loop:** Use LangGraph `interrupt()`, and the UI renders it as an approval card.
- **Frontend actions:** Tools defined in React are passed in via state. You bind them in your LLM call so the agent can use them.

### What stays unchanged

- Graph structure, nodes, edges, prompts and LLM logic.
- Existing checkpointer and tools.

### Caveats

- State is serialized to JSON, so it must be JSON-friendly. Keep big or non-serializable objects (DataFrames, clients) out of the synced fields.
- Anything in state is visible to the browser, so keep secrets out.
- Package names and APIs have changed between CopilotKit versions (for example `CopilotKitState`, `copilotkit_emit_state`). Check the current LangGraph docs before coding.

## 8. CopilotKit Intelligence

### What it is

A **server-side layer** that adds persistence and learning to a CopilotKit app you already have. Your frontend and your agent stay where they are. Without it, the runtime is stateless (plain SSE streaming): a page refresh loses the chat, and the agent forgets the user.

It is fully self-hostable on your infrastructure, or managed in CopilotKit Cloud.

### Features

| Feature | What it does |
|---|---|
| Rich Threads (AG-UI Streams) | Conversations survive reloads, devices and sessions, with messages, generative UI and live runs restored as they were. Streams reconnect mid-run and catch up across tabs and devices |
| User Memories | Durable facts and preferences carried across conversations, recalled semantically rather than by keyword |
| Automatic Learning | Completed threads become evidence-backed Insights and reviewed, reusable Skills you publish yourself. No fine-tuning needed |
| Product Analytics | See what agents do and where users get value, from the same interaction data |
| Inspector | Watch threads, learning and tool calls from your app on localhost |
| Channels | Managed Slack and Teams channels |

### Example (the refund copilot)

- **Threads:** An agent starts a refund at 4pm, and the user closes the laptop. They reopen on their phone the next day, and the chat and the Approval card are still there.
- **Memories:** The user once said "always email me refund confirmations". Weeks later, in a new conversation, the agent recalls that preference and applies it.
- **Automatic Learning:** After many completed threads, the platform notices that damaged-item refunds need a photo first. It proposes this as a reusable Skill, and you review it before publishing.
- **Analytics:** You see that 30% of refund threads end at the approval step, so you investigate why.

### How it is wired

Your runtime config gets an `intelligence` option and an `identifyUser` function. `identifyUser` tells the platform who the user is, so threads and memories are scoped per user. Setup is roughly:

```bash
npx copilotkit@latest login
npx copilotkit@latest project select   # writes CPK_INTELLIGENCE_API_KEY to .env
```

The agent code does not change.

### Caveats

- **Plans:** It is a paid or enterprise-oriented product. Memory is available when the license carries the memory feature, which today ships in the enterprise plan. Self-hosting needs Kubernetes 1.28+, Helm 3.12+ and Postgres 14+.
- **Maturity:** Analytics and self-improvement were described as "coming next" in the May 2026 launch coverage. Check the docs for what is GA today.
- **Alternative:** If you only need durable chat history, run without Intelligence: use SSE mode with a local runner such as `SqliteAgentRunner`, or use LangGraph's own checkpointer. Intelligence is worth it mainly for memory, learning, analytics and multi-device sync.

## 9. Sources

- [CopilotKit GitHub](https://github.com/CopilotKit/CopilotKit)
- [CopilotKit README](https://raw.githubusercontent.com/copilotkit/CopilotKit/HEAD/README.md)
- [Better Stack guide](https://betterstack.com/community/guides/ai/copilotkit-agent-native/)
- [similarlabs](https://similarlabs.com/p/copilotkit)
- [Intelligence overview](https://docs.copilotkit.ai/angular/google-adk/intelligence/overview)
- [Intelligence quickstart](https://docs.copilotkit.ai/intelligence/quickstart)
- [Memories docs](https://docs.copilotkit.ai/intelligence/memories)
- [Enterprise Intelligence launch blog](https://www.copilotkit.ai/blog/copilotkit-enterprise-intelligence-platform)
- [MarkTechPost coverage](https://www.marktechpost.com/2026/05/06/copilotkit-introduces-enterprise-intelligence-platform-that-gives-agentic-applications-persistent-memory-across-sessions-and-devices/)
