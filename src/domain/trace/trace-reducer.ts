import type { ServerMessage } from "../../protocol/types.js";
import type {
  HeartbeatEntry,
  TokenBatchEntry,
  TraceEntry,
  TraceState,
} from "./types.js";
import { INITIAL_TRACE_STATE } from "./types.js";

interface PendingTokenBatch {
  streamId: string;
  text: string;
  tokenCount: number;
  startSeq: number;
  endSeq: number;
  startedAt: number;
}

export interface TraceReduceContext {
  readonly snapshotByteSize?: (dataRef: string) => number;
}

/**
 * Stateful reducer with internal token batching.
 * Call {@link flush} before reading final state on teardown.
 */
export class TraceReducer {
  private pendingBatch: PendingTokenBatch | null = null;

  reduce(state: TraceState, event: ServerMessage, ctx: TraceReduceContext = {}): TraceState {
    if (event.type === "TOKEN") {
      return this.reduceToken(state, event);
    }

    const flushed = this.flushPendingBatch(state);
    return this.reduceNonToken(flushed, event, ctx);
  }

  flush(state: TraceState): TraceState {
    return this.flushPendingBatch(state);
  }

  reset(): TraceState {
    this.pendingBatch = null;
    return INITIAL_TRACE_STATE;
  }

  private reduceToken(
    state: TraceState,
    event: Extract<ServerMessage, { type: "TOKEN" }>,
  ): TraceState {
    const now = Date.now();

    if (
      this.pendingBatch &&
      this.pendingBatch.streamId === event.stream_id &&
      event.seq > this.pendingBatch.endSeq
    ) {
      this.pendingBatch = {
        ...this.pendingBatch,
        text: this.pendingBatch.text + event.text,
        tokenCount: this.pendingBatch.tokenCount + 1,
        endSeq: event.seq,
      };
      return state;
    }

    if (
      this.pendingBatch &&
      this.pendingBatch.streamId === event.stream_id &&
      event.seq <= this.pendingBatch.endSeq
    ) {
      return state;
    }

    const withFlush = this.flushPendingBatch(state);
    this.pendingBatch = {
      streamId: event.stream_id,
      text: event.text,
      tokenCount: 1,
      startSeq: event.seq,
      endSeq: event.seq,
      startedAt: now,
    };
    return withFlush;
  }

  private flushPendingBatch(state: TraceState): TraceState {
    if (!this.pendingBatch) {
      return state;
    }

    const batch = this.pendingBatch;
    this.pendingBatch = null;

    const existing = state.entries.find(
      (e) => e.kind === "token_batch" && e.startSeq === batch.startSeq,
    );
    if (existing) {
      return state;
    }

    const entry: TokenBatchEntry = {
      kind: "token_batch",
      id: `batch:${batch.streamId}:${batch.startSeq}`,
      streamId: batch.streamId,
      tokenCount: batch.tokenCount,
      durationMs: Date.now() - batch.startedAt,
      text: batch.text,
      startSeq: batch.startSeq,
      endSeq: batch.endSeq,
    };

    return {
      ...state,
      entries: [...state.entries, entry],
    };
  }

  private reduceNonToken(
    state: TraceState,
    event: ServerMessage,
    ctx: TraceReduceContext,
  ): TraceState {
    if (state.entries.some((e) => "seq" in e && e.seq === event.seq && e.kind !== "heartbeat")) {
      return state;
    }

    switch (event.type) {
      case "TOOL_CALL": {
        const entry: TraceEntry = {
          kind: "tool_call",
          id: `tool_call:${event.call_id}`,
          callId: event.call_id,
          toolName: event.tool_name,
          args: event.args,
          seq: event.seq,
          streamId: event.stream_id,
          linkedResultId: null,
        };
        return { ...state, entries: [...state.entries, entry] };
      }
      case "TOOL_RESULT": {
        const entries = state.entries.map((e) => {
          if (e.kind === "tool_call" && e.callId === event.call_id) {
            return { ...e, linkedResultId: `tool_result:${event.call_id}` };
          }
          return e;
        });
        const entry: TraceEntry = {
          kind: "tool_result",
          id: `tool_result:${event.call_id}`,
          callId: event.call_id,
          result: event.result,
          seq: event.seq,
          streamId: event.stream_id,
          linkedCallId: `tool_call:${event.call_id}`,
        };
        if (entries.some((e) => e.id === entry.id)) {
          return state;
        }
        return { ...state, entries: [...entries, entry] };
      }
      case "CONTEXT_SNAPSHOT": {
        const dataRef = `${event.context_id}:${event.seq}`;
        const byteSize = ctx.snapshotByteSize?.(dataRef) ?? 0;
        const entry: TraceEntry = {
          kind: "context_snapshot",
          id: `ctx:${dataRef}`,
          contextId: event.context_id,
          seq: event.seq,
          dataRef,
          byteSize,
        };
        return { ...state, entries: [...state.entries, entry] };
      }
      case "PING": {
        const entry: HeartbeatEntry = {
          kind: "heartbeat",
          id: `ping:${event.seq}`,
          seq: event.seq,
          direction: "ping",
          challenge: event.challenge,
          corrupt: event.challenge.length === 0,
        };
        if (state.entries.some((e) => e.id === entry.id)) {
          return state;
        }
        return { ...state, entries: [...state.entries, entry] };
      }
      case "STREAM_END": {
        const entry: TraceEntry = {
          kind: "stream_end",
          id: `stream_end:${event.stream_id}:${event.seq}`,
          streamId: event.stream_id,
          seq: event.seq,
        };
        return { ...state, entries: [...state.entries, entry] };
      }
      case "ERROR": {
        const entry: TraceEntry = {
          kind: "error",
          id: `error:${event.seq}`,
          seq: event.seq,
          code: event.code,
          message: event.message,
        };
        return { ...state, entries: [...state.entries, entry] };
      }
      default:
        return state;
    }
  }
}

export function recordPong(state: TraceState, seq: number, challenge: string): TraceState {
  const id = `pong:${seq}`;
  if (state.entries.some((e) => e.id === id)) {
    return state;
  }
  const entry: HeartbeatEntry = {
    kind: "heartbeat",
    id,
    seq,
    direction: "pong",
    challenge,
    corrupt: false,
  };
  return { ...state, entries: [...state.entries, entry] };
}

export function setTraceFilters(
  state: TraceState,
  filters: Partial<TraceState["filters"]>,
): TraceState {
  return {
    ...state,
    filters: {
      types: filters.types ?? state.filters.types,
      search: filters.search ?? state.filters.search,
    },
  };
}

export function setTraceHighlight(state: TraceState, seq: number | null): TraceState {
  if (state.highlightSeq === seq) {
    return state;
  }
  return { ...state, highlightSeq: seq };
}
