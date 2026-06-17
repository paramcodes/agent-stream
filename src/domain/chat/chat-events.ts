// ─────────────────────────────────────────────────────────────
// Chat stream events — normalized input to ChatStateBuilder
// ─────────────────────────────────────────────────────────────

export interface ChatEventBase {
  readonly seq: number;
  readonly streamId: string;
}

export interface MessageStartEvent extends ChatEventBase {
  readonly type: "MESSAGE_START";
  readonly messageId?: string;
}

export interface TokenEvent extends ChatEventBase {
  readonly type: "TOKEN";
  readonly text: string;
}

export interface ToolCallEvent extends ChatEventBase {
  readonly type: "TOOL_CALL";
  readonly callId: string;
  readonly toolName: string;
  readonly args: Record<string, unknown>;
}

export interface ToolResultEvent extends ChatEventBase {
  readonly type: "TOOL_RESULT";
  readonly callId: string;
  readonly result: Record<string, unknown>;
}

export interface MessageEndEvent extends ChatEventBase {
  readonly type: "MESSAGE_END";
}

export type ChatStreamEvent =
  | MessageStartEvent
  | TokenEvent
  | ToolCallEvent
  | ToolResultEvent
  | MessageEndEvent;

export type ChatStreamEventType = ChatStreamEvent["type"];

export const CHAT_STREAM_EVENT_TYPES: readonly ChatStreamEventType[] = [
  "MESSAGE_START",
  "TOKEN",
  "TOOL_CALL",
  "TOOL_RESULT",
  "MESSAGE_END",
] as const;

export interface ChatBuilderSnapshot {
  readonly version: 1;
  readonly state: import("./types.js").ChatState;
  readonly appliedSeqs: readonly number[];
}
