import { chatStore } from "../stores/chat-store.js";
import {
  selectActiveAgentMessage,
  selectActiveStreamId,
  selectConversationPhase,
  selectIsStreaming,
  selectIsWaitingForTool,
  selectMessageCount,
  selectMessages,
  selectChatHighlightSeq,
  selectAgentMessageByStreamId,
  selectSegmentsByStreamId,
} from "../stores/selectors/chat-selectors.js";
import { useStoreSlice } from "./use-store-slice.js";

export function useMessages() {
  return useStoreSlice(chatStore, selectMessages);
}

export function useMessageCount() {
  return useStoreSlice(chatStore, selectMessageCount);
}

export function useActiveStreamId() {
  return useStoreSlice(chatStore, selectActiveStreamId);
}

export function useConversationPhase() {
  return useStoreSlice(chatStore, selectConversationPhase);
}

export function useActiveAgentMessage() {
  return useStoreSlice(chatStore, selectActiveAgentMessage);
}

export function useIsStreaming() {
  return useStoreSlice(chatStore, selectIsStreaming);
}

export function useIsWaitingForTool() {
  return useStoreSlice(chatStore, selectIsWaitingForTool);
}

export function useAgentMessage(streamId: string) {
  return useStoreSlice(chatStore, selectAgentMessageByStreamId(streamId));
}

export function useStreamSegments(streamId: string) {
  return useStoreSlice(chatStore, selectSegmentsByStreamId(streamId));
}

export function useChatHighlightSeq() {
  return useStoreSlice(chatStore, selectChatHighlightSeq);
}

export function useChatStore() {
  return useStoreSlice(chatStore, (s) => s);
}
