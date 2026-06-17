// ─────────────────────────────────────────────────────────────
// WebSocket protocol types (mirrors agent-server/src/types.ts)
// ─────────────────────────────────────────────────────────────

export interface Sequenced {
  readonly seq: number;
}

export interface TokenMessage extends Sequenced {
  type: "TOKEN";
  text: string;
  stream_id: string;
}

export interface ToolCallMessage extends Sequenced {
  type: "TOOL_CALL";
  call_id: string;
  tool_name: string;
  args: Record<string, unknown>;
  stream_id: string;
}

export interface ToolResultMessage extends Sequenced {
  type: "TOOL_RESULT";
  call_id: string;
  result: Record<string, unknown>;
  stream_id: string;
}

export interface ContextSnapshotMessage extends Sequenced {
  type: "CONTEXT_SNAPSHOT";
  context_id: string;
  data: Record<string, unknown>;
}

export interface PingMessage extends Sequenced {
  type: "PING";
  challenge: string;
}

export interface StreamEndMessage extends Sequenced {
  type: "STREAM_END";
  stream_id: string;
}

export interface ErrorMessage extends Sequenced {
  type: "ERROR";
  code: string;
  message: string;
}

export type ServerMessage =
  | TokenMessage
  | ToolCallMessage
  | ToolResultMessage
  | ContextSnapshotMessage
  | PingMessage
  | StreamEndMessage
  | ErrorMessage;

export type ServerMessageType = ServerMessage["type"];

// ── Engine types ──────────────────────────────────────────────

export type ReceiveAction = "processed" | "buffered" | "duplicate" | "invalid";

export interface ReceiveResult {
  action: ReceiveAction;
  /** Events emitted in strict seq order during this receive call. */
  processed: readonly ServerMessage[];
  reason?: string;
}

export interface ProtocolEngineState {
  highestReceivedSeq: number;
  highestProcessedSeq: number;
  nextExpectedSeq: number;
  bufferedSeqs: readonly number[];
  bufferedCount: number;
  processedCount: number;
  isReplaying: boolean;
  isPaused: boolean;
}

export type EventHandler = (event: ServerMessage) => void;

export interface ProtocolEngineOptions {
  onEvent: EventHandler;
  onDuplicate?: (event: ServerMessage) => void;
  /** Initial seq cursor after reset. Server starts at seq 1. */
  initialSeq?: number;
}
