import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { EventType, type BaseEvent } from "@ag-ui/client";
import type { AgentRunnerRunRequest } from "@copilotkit/runtime/v2";
import type pg from "pg";
import { lastValueFrom, toArray, type Observable } from "rxjs";
import { memoryPool } from "./memory-pool.js";
import { CHAT_SCHEMA, PostgresAgentRunner } from "./postgres-runner.js";

let db: pg.Pool;
let runner: PostgresAgentRunner;
beforeEach(async () => {
  db = memoryPool();
  await db.query(CHAT_SCHEMA);
  runner = new PostgresAgentRunner(db);
});

const collect = (events: Observable<BaseEvent>) => lastValueFrom(events.pipe(toArray()));
const types = (events: BaseEvent[]) => events.map((e) => e.type);

// Stands in for the LangGraph agent: replies "hi". With `hold`, it waits mid-run until release() or abortRun().
function stubAgent({ hold = false } = {}) {
  let aborted = false;
  let release = () => {};
  const gate = hold ? new Promise<void>((resolve) => (release = resolve)) : undefined;
  return {
    release: () => release(),
    abortRun: () => {
      aborted = true;
      release();
    },
    wasAborted: () => aborted,
    async runAgent(input: { threadId: string; runId: string }, subscriber: { onEvent: (p: { event: BaseEvent }) => void }) {
      const emit = (event: object) => subscriber.onEvent({ event: event as BaseEvent });
      emit({ type: EventType.RUN_STARTED, threadId: input.threadId, runId: input.runId });
      emit({ type: EventType.TEXT_MESSAGE_START, messageId: `m-${input.runId}`, role: "assistant" });
      await gate;
      emit({ type: EventType.TEXT_MESSAGE_CONTENT, messageId: `m-${input.runId}`, delta: "hi" });
      emit({ type: EventType.TEXT_MESSAGE_END, messageId: `m-${input.runId}` });
      emit({ type: EventType.RUN_FINISHED, threadId: input.threadId, runId: input.runId });
    },
  };
}

const request = (runId: string, agent = stubAgent(), ownerId = "alice", threadId = "t1"): AgentRunnerRunRequest =>
  ({ threadId, agent, ownerId, input: { threadId, runId, messages: [{ id: `u-${runId}`, role: "user", content: "hello" }], tools: [], context: [], state: {}, forwardedProps: {} } }) as unknown as AgentRunnerRunRequest;

describe("PostgresAgentRunner", () => {
  it("stores a run and replays it on connect, also from a new runner (a restart)", async () => {
    const live = await collect(runner.run(request("r1")));
    assert.deepEqual(types(live).at(0), EventType.RUN_STARTED);
    assert.deepEqual(types(live).at(-1), EventType.RUN_FINISHED);

    for (const r of [runner, new PostgresAgentRunner(db)]) {
      const replayed = await collect(r.connect({ threadId: "t1", ownerId: "alice" }));
      assert.deepEqual(types(replayed), [EventType.RUN_STARTED, EventType.TEXT_MESSAGE_START, EventType.TEXT_MESSAGE_CONTENT, EventType.TEXT_MESSAGE_END, EventType.RUN_FINISHED]);
      assert.equal((replayed[2] as unknown as { delta: string }).delta, "hi");
    }
  });

  it("keeps the history of several runs of a thread in order", async () => {
    await collect(runner.run(request("r1")));
    await collect(runner.run(request("r2")));
    const replayed = await collect(runner.connect({ threadId: "t1", ownerId: "alice" }));
    assert.deepEqual(replayed.filter((e) => e.type === EventType.RUN_STARTED).map((e) => (e as unknown as { runId: string }).runId), ["r1", "r2"]);
  });

  it("only lets the owner of a thread reach it", async () => {
    await collect(runner.run(request("r1")));
    assert.equal(await runner.isThreadAccessible("t1", { ownerId: "alice" }), true);
    assert.equal(await runner.isThreadAccessible("t1", { ownerId: "bob" }), false);
    assert.equal(await runner.isThreadAccessible("new-thread", { ownerId: "bob" }), true);
    assert.deepEqual(await collect(runner.connect({ threadId: "t1", ownerId: "bob" })), []);
    await assert.rejects(collect(runner.run(request("r2", stubAgent(), "bob"))), { code: "THREAD_ACCESS_DENIED" });
  });

  it("refuses a second run while one is in progress, then allows it", async () => {
    const agent = stubAgent({ hold: true });
    const first = collect(runner.run(request("r1", agent)));
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(await runner.isRunning({ threadId: "t1", ownerId: "alice" }), true);
    await assert.rejects(collect(runner.run(request("r2"))), { code: "THREAD_ALREADY_RUNNING" });

    agent.release();
    await first;
    assert.equal(await runner.isRunning({ threadId: "t1", ownerId: "alice" }), false);
    await collect(runner.run(request("r2")));
  });

  it("streams a running run to a client that connects midway, without repeating messages", async () => {
    const agent = stubAgent({ hold: true });
    const first = collect(runner.run(request("r1", agent)));
    await new Promise((resolve) => setTimeout(resolve, 20));

    const connected = collect(runner.connect({ threadId: "t1", ownerId: "alice" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    agent.release();
    await first;
    const events = await connected;
    assert.deepEqual(types(events), [EventType.RUN_STARTED, EventType.TEXT_MESSAGE_START, EventType.TEXT_MESSAGE_CONTENT, EventType.TEXT_MESSAGE_END, EventType.RUN_FINISHED]);
  });

  it("does not repeat a run that finishes while a client is connecting", async () => {
    const agent = stubAgent({ hold: true });
    const first = collect(runner.run(request("r1", agent)));
    await new Promise((resolve) => setTimeout(resolve, 20));

    const connected = collect(runner.connect({ threadId: "t1", ownerId: "alice" }));
    agent.release(); // finishes while connect is still reading the history
    await first;
    assert.equal(types(await connected).filter((t) => t === EventType.RUN_FINISHED).length, 1);
  });

  it("stops a running run and ends it cleanly", async () => {
    const agent = stubAgent({ hold: true });
    const running = collect(runner.run(request("r1", agent)));
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(await runner.stop({ threadId: "t1", ownerId: "bob" }), false);
    assert.equal(await runner.stop({ threadId: "t1", ownerId: "alice" }), true);
    assert.equal(agent.wasAborted(), true);
    assert.equal(await runner.isRunning({ threadId: "t1", ownerId: "alice" }), false);
    assert.equal(types(await running).at(-1), EventType.RUN_FINISHED);
  });
});
