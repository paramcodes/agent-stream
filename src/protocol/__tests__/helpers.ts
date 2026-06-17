export {
  resetSeqCounter,
  nextSeq,
  token,
  toolCall,
  toolResult,
  ping,
  streamEnd,
} from "../../test/message-fixtures.js";

import type { ServerMessage } from "../types.js";

export function collectEvents(
  engine: { receive: (e: unknown) => { processed: ServerMessage[] } },
  events: ServerMessage[],
): ServerMessage[] {
  const out: ServerMessage[] = [];
  for (const event of events) {
    const result = engine.receive(event);
    out.push(...result.processed);
  }
  return out;
}
