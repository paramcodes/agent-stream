import type { ServerMessage } from "../protocol/types.js";

let seqCounter = 0;

export function resetSeqCounter(start = 0): void {
  seqCounter = start;
}

export function nextSeq(): number {
  seqCounter += 1;
  return seqCounter;
}

export function token(
  text: string,
  overrides: Partial<Extract<ServerMessage, { type: "TOKEN" }>> = {},
): Extract<ServerMessage, { type: "TOKEN" }> {
  return {
    type: "TOKEN",
    seq: overrides.seq ?? nextSeq(),
    text,
    stream_id: overrides.stream_id ?? "s_test",
    ...overrides,
  };
}

export function toolCall(
  overrides: Partial<Extract<ServerMessage, { type: "TOOL_CALL" }>> = {},
): Extract<ServerMessage, { type: "TOOL_CALL" }> {
  return {
    type: "TOOL_CALL",
    seq: overrides.seq ?? nextSeq(),
    call_id: overrides.call_id ?? "tc_01",
    tool_name: overrides.tool_name ?? "lookup",
    args: overrides.args ?? { q: "test" },
    stream_id: overrides.stream_id ?? "s_test",
    ...overrides,
  };
}

export function toolResult(
  overrides: Partial<Extract<ServerMessage, { type: "TOOL_RESULT" }>> = {},
): Extract<ServerMessage, { type: "TOOL_RESULT" }> {
  return {
    type: "TOOL_RESULT",
    seq: overrides.seq ?? nextSeq(),
    call_id: overrides.call_id ?? "tc_01",
    result: overrides.result ?? { ok: true },
    stream_id: overrides.stream_id ?? "s_test",
    ...overrides,
  };
}

export function ping(
  overrides: Partial<Extract<ServerMessage, { type: "PING" }>> = {},
): Extract<ServerMessage, { type: "PING" }> {
  return {
    type: "PING",
    seq: overrides.seq ?? nextSeq(),
    challenge: overrides.challenge ?? "abc123",
    ...overrides,
  };
}

export function streamEnd(
  overrides: Partial<Extract<ServerMessage, { type: "STREAM_END" }>> = {},
): Extract<ServerMessage, { type: "STREAM_END" }> {
  return {
    type: "STREAM_END",
    seq: overrides.seq ?? nextSeq(),
    stream_id: overrides.stream_id ?? "s_test",
    ...overrides,
  };
}
