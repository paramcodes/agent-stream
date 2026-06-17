export type TraceEntryKind =
  | "token_batch"
  | "tool_call"
  | "tool_result"
  | "context_snapshot"
  | "heartbeat"
  | "error"
  | "stream_end";

export interface TokenBatchEntry {
  readonly kind: "token_batch";
  readonly id: string;
  readonly streamId: string;
  readonly tokenCount: number;
  readonly durationMs: number;
  readonly text: string;
  readonly startSeq: number;
  readonly endSeq: number;
}

export interface ToolCallEntry {
  readonly kind: "tool_call";
  readonly id: string;
  readonly callId: string;
  readonly toolName: string;
  readonly args: Record<string, unknown>;
  readonly seq: number;
  readonly streamId: string;
  readonly linkedResultId: string | null;
}

export interface ToolResultEntry {
  readonly kind: "tool_result";
  readonly id: string;
  readonly callId: string;
  readonly result: Record<string, unknown>;
  readonly seq: number;
  readonly streamId: string;
  readonly linkedCallId: string;
}

export interface ContextSnapshotEntry {
  readonly kind: "context_snapshot";
  readonly id: string;
  readonly contextId: string;
  readonly seq: number;
  readonly dataRef: string;
  readonly byteSize: number;
}

export interface HeartbeatEntry {
  readonly kind: "heartbeat";
  readonly id: string;
  readonly seq: number;
  readonly direction: "ping" | "pong";
  readonly challenge: string;
  readonly corrupt: boolean;
}

export interface ErrorEntry {
  readonly kind: "error";
  readonly id: string;
  readonly seq: number;
  readonly code: string;
  readonly message: string;
}

export interface StreamEndEntry {
  readonly kind: "stream_end";
  readonly id: string;
  readonly streamId: string;
  readonly seq: number;
}

export type TraceEntry =
  | TokenBatchEntry
  | ToolCallEntry
  | ToolResultEntry
  | ContextSnapshotEntry
  | HeartbeatEntry
  | ErrorEntry
  | StreamEndEntry;

export interface TraceFilters {
  readonly types: readonly TraceEntryKind[];
  readonly search: string;
}

export interface TraceState {
  readonly entries: readonly TraceEntry[];
  readonly filters: TraceFilters;
  readonly highlightSeq: number | null;
}

export const INITIAL_TRACE_STATE: TraceState = {
  entries: [],
  filters: { types: [], search: "" },
  highlightSeq: null,
};
