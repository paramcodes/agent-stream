export interface TextSegment {
  readonly kind: "text";
  readonly id: string;
  readonly streamId: string;
  readonly text: string;
  readonly startSeq: number;
  readonly endSeq: number;
  readonly frozen: boolean;
}

export type ToolCallStatus = "pending_ack" | "waiting_result" | "completed";

export interface ToolCallSegment {
  readonly kind: "tool_call";
  readonly id: string;
  readonly callId: string;
  readonly streamId: string;
  readonly toolName: string;
  readonly args: Record<string, unknown>;
  readonly result: Record<string, unknown> | null;
  readonly status: ToolCallStatus;
  readonly seq: number;
  readonly resultSeq: number | null;
}

export type StreamSegment = TextSegment | ToolCallSegment;

export type AgentMessageStatus = "streaming" | "completed" | "error";

export interface AgentMessage {
  readonly id: string;
  readonly streamId: string;
  readonly role: "agent";
  readonly segments: readonly StreamSegment[];
  readonly status: AgentMessageStatus;
  readonly startSeq: number;
  readonly endSeq: number | null;
  readonly errorMessage: string | null;
}

export interface UserMessage {
  readonly id: string;
  readonly role: "user";
  readonly content: string;
  readonly sentAt: number;
}

export type ChatMessage = UserMessage | AgentMessage;

export type ConversationPhase = "idle" | "streaming" | "waiting_for_tool_result" | "completed";

export interface ChatState {
  readonly messages: readonly ChatMessage[];
  readonly activeStreamId: string | null;
  readonly phase: ConversationPhase;
  readonly highlightSeq: number | null;
}

export const INITIAL_CHAT_STATE: ChatState = {
  messages: [],
  activeStreamId: null,
  phase: "idle",
  highlightSeq: null,
};
