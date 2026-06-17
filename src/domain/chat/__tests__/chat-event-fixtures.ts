import type {
  ChatStreamEvent,
  MessageEndEvent,
  MessageStartEvent,
  TokenEvent,
  ToolCallEvent,
  ToolResultEvent,
} from "../chat-events.js";

let seq = 0;

export function resetChatEventSeq(start = 0): void {
  seq = start;
}

function nextSeq(): number {
  seq += 1;
  return seq;
}

export function messageStart(
  streamId = "s_01",
  overrides: Partial<MessageStartEvent> = {},
): MessageStartEvent {
  return {
    type: "MESSAGE_START",
    seq: overrides.seq ?? nextSeq(),
    streamId,
    ...overrides,
  };
}

export function chatToken(
  text: string,
  streamId = "s_01",
  overrides: Partial<TokenEvent> = {},
): TokenEvent {
  return {
    type: "TOKEN",
    seq: overrides.seq ?? nextSeq(),
    streamId,
    text,
    ...overrides,
  };
}

export function chatToolCall(
  overrides: Partial<ToolCallEvent> & { streamId?: string } = {},
): ToolCallEvent {
  const streamId = overrides.streamId ?? "s_01";
  return {
    type: "TOOL_CALL",
    seq: overrides.seq ?? nextSeq(),
    streamId,
    callId: overrides.callId ?? "tc_01",
    toolName: overrides.toolName ?? "lookup",
    args: overrides.args ?? { q: "test" },
    ...overrides,
  };
}

export function chatToolResult(
  overrides: Partial<ToolResultEvent> & { streamId?: string } = {},
): ToolResultEvent {
  const streamId = overrides.streamId ?? "s_01";
  return {
    type: "TOOL_RESULT",
    seq: overrides.seq ?? nextSeq(),
    streamId,
    callId: overrides.callId ?? "tc_01",
    result: overrides.result ?? { ok: true },
    ...overrides,
  };
}

export function messageEnd(
  streamId = "s_01",
  overrides: Partial<MessageEndEvent> = {},
): MessageEndEvent {
  return {
    type: "MESSAGE_END",
    seq: overrides.seq ?? nextSeq(),
    streamId,
    ...overrides,
  };
}

export function applyAll(
  builder: { apply: (e: ChatStreamEvent) => unknown },
  events: readonly ChatStreamEvent[],
): void {
  for (const event of events) {
    builder.apply(event);
  }
}
