import { EventType, compactEvents, type BaseEvent, type RunStartedEvent } from "@ag-ui/client";
import {
  AgentRunner,
  ThreadAccessDeniedError,
  ThreadAlreadyRunningError,
  finalizeRunEvents,
  type AgentRunnerConnectRequest,
  type AgentRunnerIsRunningRequest,
  type AgentRunnerRunRequest,
  type AgentRunnerStopRequest,
  type LocalThreadEndpointScope,
} from "@copilotkit/runtime/v2";
import type pg from "pg";
import { ReplaySubject, type Observable } from "rxjs";

// What the UI renders: the AG-UI events of every finished run, replayed when the page reloads.
// (The agent's own checkpointer holds the graph state.) `threads` doubles as the run lock:
// current_run_id is set while a run is in progress.
export const CHAT_SCHEMA = `
CREATE TABLE IF NOT EXISTS threads (
  thread_id      TEXT PRIMARY KEY,
  owner_id       TEXT NOT NULL,
  current_run_id TEXT,
  run_started_at TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS runs (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread_id  TEXT NOT NULL REFERENCES threads(thread_id) ON DELETE CASCADE,
  run_id     TEXT NOT NULL UNIQUE,
  events     JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS runs_thread_idx ON runs (thread_id, id);
`;

// A run that has not finished within this long is taken for dead (e.g. the server crashed), so its thread is not locked forever.
const RUN_LEASE_MS = 10 * 60_000;
const UNIQUE_VIOLATION = "23505";

// The runtime leaves the owner undefined when no identity is configured. Prefixing keeps user ids from ever equalling it.
const ownerKey = (ownerId: string | undefined) => (ownerId === undefined ? "server" : `user:${ownerId}`);
const messageIdOf = (event: BaseEvent) => {
  const { messageId } = event as { messageId?: unknown };
  return typeof messageId === "string" ? messageId : undefined;
};

interface ActiveRun {
  runId: string;
  agent: AgentRunnerRunRequest["agent"];
  subject: ReplaySubject<BaseEvent>; // every event of the run so far, for clients that connect while it runs
  stopRequested: boolean;
}

// AgentRunner that keeps thread history in Postgres, so it survives restarts and is shared by every server instance.
// A run's live events are only streamed to clients connected to the instance that executes it.
export class PostgresAgentRunner extends AgentRunner {
  private readonly active = new Map<string, ActiveRun>();

  constructor(private readonly db: Pick<pg.Pool, "query">) {
    super();
  }

  async isThreadAccessible(threadId: string, { ownerId }: LocalThreadEndpointScope): Promise<boolean> {
    const owner = await this.ownerOf(threadId);
    return owner === undefined || owner === ownerKey(ownerId);
  }

  run(request: AgentRunnerRunRequest): Observable<BaseEvent> {
    const subject = new ReplaySubject<BaseEvent>(Infinity);
    this.execute(request, subject).catch((error) => subject.error(error));
    return subject.asObservable();
  }

  connect({ threadId, ownerId }: AgentRunnerConnectRequest): Observable<BaseEvent> {
    const subject = new ReplaySubject<BaseEvent>(Infinity);
    this.replay(threadId, ownerId, subject).catch((error) => subject.error(error));
    return subject.asObservable();
  }

  async isRunning({ threadId, ownerId }: AgentRunnerIsRunningRequest): Promise<boolean> {
    if (!(await this.ownsThread(threadId, ownerId))) return false;
    const { rows } = await this.db.query("SELECT 1 FROM threads WHERE thread_id = $1 AND current_run_id IS NOT NULL", [threadId]);
    return rows.length > 0;
  }

  async stop({ threadId, runId, ownerId }: AgentRunnerStopRequest): Promise<boolean> {
    const run = this.active.get(threadId);
    if (!run || run.stopRequested || (runId !== undefined && runId !== run.runId)) return false;
    if (!(await this.ownsThread(threadId, ownerId))) return false;
    run.stopRequested = true;
    try {
      // Unlock right away, so the user can send the next message while the aborted run wraps up.
      await this.unlock(threadId, run.runId);
      run.agent.abortRun();
      return true;
    } catch (error) {
      console.error("Failed to abort agent run", error);
      run.stopRequested = false;
      return false;
    }
  }

  private async execute({ threadId, agent, input, ownerId }: AgentRunnerRunRequest, subject: ReplaySubject<BaseEvent>) {
    await this.lock(threadId, ownerKey(ownerId), input.runId);
    const run: ActiveRun = { runId: input.runId, agent, subject, stopRequested: false };
    this.active.set(threadId, run);
    const events: BaseEvent[] = [];
    const emit = (event: BaseEvent) => {
      events.push(event);
      subject.next(event);
    };

    try {
      const history = await this.historicEvents(threadId);
      const seenMessageIds = new Set(history.flatMap((e) => [messageIdOf(e), ...((e as RunStartedEvent).input?.messages ?? []).map((m) => m.id)]));
      // The client resends the whole conversation: keep only what is new in this run's RUN_STARTED.
      const newInput = { ...input, messages: input.messages.filter((m) => !seenMessageIds.has(m.id)) };

      try {
        await agent.runAgent(input, {
          onEvent: ({ event }) => emit(event.type === EventType.RUN_STARTED && !event.input ? { ...event, input: newInput } : event),
        });
      } catch (error) {
        if (!run.stopRequested) console.error("Agent run failed", { threadId, runId: input.runId }, error);
      }

      if (run.stopRequested && !events.some((e) => e.type === EventType.RUN_STARTED)) {
        events.unshift({ type: EventType.RUN_STARTED, threadId, runId: input.runId, input: newInput } as RunStartedEvent);
        subject.next(events[0]);
      }
      // Closes whatever the run left open (messages, tool calls) and appends RUN_FINISHED / RUN_ERROR when missing.
      for (const event of finalizeRunEvents(events, { stopRequested: run.stopRequested, protocolVersion: input.protocolVersion })) {
        subject.next(event);
      }
      if (events.length > 0) await this.storeRun(threadId, input.runId, events);
    } finally {
      await this.unlock(threadId, input.runId);
      if (this.active.get(threadId) === run) this.active.delete(threadId);
      subject.complete();
    }
  }

  private async replay(threadId: string, ownerId: string | undefined, out: ReplaySubject<BaseEvent>) {
    if (!(await this.ownsThread(threadId, ownerId))) return out.complete();

    const live = this.active.get(threadId); // looked up before reading history, so a run finishing meanwhile is not lost
    const history = compactEvents(await this.historicEvents(threadId));
    const sentMessageIds = new Set<string>();
    for (const event of history) {
      out.next(event);
      const id = messageIdOf(event);
      if (id) sentMessageIds.add(id);
    }
    // No live part, or the run finished meanwhile and is already part of the history.
    if (!live || history.some((e) => e.type === EventType.RUN_STARTED && (e as RunStartedEvent).runId === live.runId)) return out.complete();

    live.subject.subscribe({
      next: (event) => {
        const id = messageIdOf(event);
        if (!id || !sentMessageIds.has(id)) out.next(event);
      },
      error: (error) => out.error(error),
      complete: () => out.complete(),
    });
  }

  // Takes the thread's run lock, and the thread itself on its first run. Fails when someone else owns the
  // thread or a run is already in progress.
  private async lock(threadId: string, owner: string, runId: string) {
    const deadBefore = new Date(Date.now() - RUN_LEASE_MS);
    // Each statement is atomic, so of two concurrent callers exactly one gets the lock.
    const relock = await this.db.query(
      `UPDATE threads SET current_run_id = $3, run_started_at = now()
       WHERE thread_id = $1 AND owner_id = $2 AND (current_run_id IS NULL OR run_started_at < $4)`,
      [threadId, owner, runId, deadBefore],
    );
    if (relock.rowCount) return;
    try {
      await this.db.query("INSERT INTO threads (thread_id, owner_id, current_run_id, run_started_at) VALUES ($1, $2, $3, now())", [threadId, owner, runId]);
      return;
    } catch (error) {
      if ((error as { code?: string }).code !== UNIQUE_VIOLATION) throw error;
    }
    throw (await this.ownerOf(threadId)) === owner ? new ThreadAlreadyRunningError() : new ThreadAccessDeniedError();
  }

  private unlock(threadId: string, runId: string) {
    return this.db.query("UPDATE threads SET current_run_id = NULL, run_started_at = NULL WHERE thread_id = $1 AND current_run_id = $2", [threadId, runId]);
  }

  private async ownerOf(threadId: string): Promise<string | undefined> {
    const { rows } = await this.db.query<{ owner_id: string }>("SELECT owner_id FROM threads WHERE thread_id = $1", [threadId]);
    return rows[0]?.owner_id;
  }

  // Unlike isThreadAccessible, an unknown thread is not owned by anyone: there is nothing to reach yet.
  private async ownsThread(threadId: string, ownerId: string | undefined) {
    return (await this.ownerOf(threadId)) === ownerKey(ownerId);
  }

  private async historicEvents(threadId: string): Promise<BaseEvent[]> {
    const { rows } = await this.db.query<{ events: BaseEvent[] }>("SELECT events FROM runs WHERE thread_id = $1 ORDER BY id", [threadId]);
    return rows.flatMap((row) => row.events);
  }

  private async storeRun(threadId: string, runId: string, events: BaseEvent[]) {
    // JSON.stringify: node-pg would turn a JS array into a Postgres array, not JSON.
    await this.db.query("INSERT INTO runs (thread_id, run_id, events) VALUES ($1, $2, $3)", [threadId, runId, JSON.stringify(compactEvents(events))]);
  }
}
