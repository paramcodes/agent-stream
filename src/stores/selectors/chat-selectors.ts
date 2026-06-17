import type { ChatStore } from "../chat-store.js";
import type { AgentMessage, ChatMessage, StreamSegment } from "../../domain/chat/types.js";

export const selectMessages = (s: ChatStore) => s.messages;
export const selectActiveStreamId = (s: ChatStore) => s.activeStreamId;
export const selectConversationPhase = (s: ChatStore) => s.phase;
export const selectChatHighlightSeq = (s: ChatStore) => s.highlightSeq;
export const selectMessageCount = (s: ChatStore) => s.messages.length;

export const selectActiveAgentMessage = (s: ChatStore): AgentMessage | null => {
  if (!s.activeStreamId) {
    return null;
  }
  for (let i = s.messages.length - 1; i >= 0; i -= 1) {
    const msg = s.messages[i];
    if (msg?.role === "agent" && msg.streamId === s.activeStreamId) {
      return msg;
    }
  }
  return null;
};

export const selectAgentMessageByStreamId =
  (streamId: string) =>
  (s: ChatStore): AgentMessage | null => {
    for (let i = s.messages.length - 1; i >= 0; i -= 1) {
      const msg = s.messages[i];
      if (msg?.role === "agent" && msg.streamId === streamId) {
        return msg;
      }
    }
    return null;
  };

export const selectSegmentsByStreamId =
  (streamId: string) =>
  (s: ChatStore): readonly StreamSegment[] => {
    const msg = selectAgentMessageByStreamId(streamId)(s);
    return msg?.segments ?? [];
  };

export const selectMessageById =
  (id: string) =>
  (s: ChatStore): ChatMessage | null =>
    s.messages.find((m) => m.id === id) ?? null;

export const selectIsStreaming = (s: ChatStore) => s.phase === "streaming";
export const selectIsWaitingForTool = (s: ChatStore) => s.phase === "waiting_for_tool_result";
