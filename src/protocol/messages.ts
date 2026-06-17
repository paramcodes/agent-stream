import type { ServerMessage, ServerMessageType } from "./types.js";

const SERVER_MESSAGE_TYPES: ReadonlySet<string> = new Set<ServerMessageType>([
  "TOKEN",
  "TOOL_CALL",
  "TOOL_RESULT",
  "CONTEXT_SNAPSHOT",
  "PING",
  "STREAM_END",
  "ERROR",
]);

export function isServerMessage(value: unknown): value is ServerMessage {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;
  const type = record.type;
  const seq = record.seq;

  if (typeof type !== "string" || !SERVER_MESSAGE_TYPES.has(type)) {
    return false;
  }

  if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 1) {
    return false;
  }

  return true;
}

export function getSeq(message: ServerMessage): number {
  return message.seq;
}
