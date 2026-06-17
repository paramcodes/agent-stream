import type { ServerMessage } from "../../protocol/types.js";
import type {
  ChatBuilderSnapshot,
  ChatStreamEvent,
  MessageEndEvent,
  MessageStartEvent,
  TokenEvent,
  ToolCallEvent,
  ToolResultEvent,
} from "./chat-events.js";
import type {
  AgentMessage,
  ChatMessage,
  ChatState,
  StreamSegment,
  TextSegment,
  ToolCallSegment,
} from "./types.js";
import { INITIAL_CHAT_STATE } from "./types.js";

function textSegmentId(streamId: string, startSeq: number): string {
  return `${streamId}:text:${startSeq}`;
}

function findAgentMessage(messages: readonly ChatMessage[], streamId: string): AgentMessage | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg?.role === "agent" && msg.streamId === streamId) {
      return msg;
    }
  }
  return null;
}

function replaceAgentMessage(
  messages: readonly ChatMessage[],
  streamId: string,
  next: AgentMessage,
): ChatMessage[] {
  const index = messages.findIndex((m) => m.role === "agent" && m.streamId === streamId);
  if (index === -1) {
    return [...messages, next];
  }
  const copy = messages.slice();
  copy[index] = next;
  return copy;
}

function lastTextSegment(segments: readonly StreamSegment[]): TextSegment | null {
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const seg = segments[i];
    if (seg?.kind === "text") {
      return seg;
    }
  }
  return null;
}

function findToolSegment(segments: readonly StreamSegment[], callId: string): ToolCallSegment | null {
  for (const seg of segments) {
    if (seg.kind === "tool_call" && seg.callId === callId) {
      return seg;
    }
  }
  return null;
}

function derivePhase(message: AgentMessage | null): ChatState["phase"] {
  if (!message) {
    return "idle";
  }
  if (message.status === "completed" || message.status === "error") {
    return "completed";
  }
  const last = message.segments[message.segments.length - 1];
  if (last?.kind === "tool_call" && last.status !== "completed") {
    return "waiting_for_tool_result";
  }
  return "streaming";
}

function cloneState(state: ChatState): ChatState {
  return {
    ...state,
    messages: state.messages.map((msg) => {
      if (msg.role === "user") {
        return { ...msg };
      }
      return {
        ...msg,
        segments: msg.segments.map((seg) => ({ ...seg })),
      };
    }),
  };
}

/**
 * Deterministic, replayable builder: chat event stream → renderable state.
 */
export class ChatStateBuilder {
  private state: ChatState;
  private readonly appliedSeqs = new Set<number>();

  constructor(initial: ChatState = INITIAL_CHAT_STATE) {
    this.state = cloneState(initial);
  }

  getState(): ChatState {
    return this.state;
  }

  /** Apply a single event. Idempotent for duplicate {@link seq}. */
  apply(event: ChatStreamEvent): ChatState {
    if (this.appliedSeqs.has(event.seq)) {
      return this.state;
    }

    switch (event.type) {
      case "MESSAGE_START":
        this.state = applyMessageStart(this.state, event);
        break;
      case "TOKEN":
        this.state = applyToken(this.state, event);
        break;
      case "TOOL_CALL":
        this.state = applyToolCall(this.state, event);
        break;
      case "TOOL_RESULT":
        this.state = applyToolResult(this.state, event);
        break;
      case "MESSAGE_END":
        this.state = applyMessageEnd(this.state, event);
        break;
    }

    this.appliedSeqs.add(event.seq);
    return this.state;
  }

  /** Fold an ordered event stream. Deterministic: same input → same output. */
  build(events: readonly ChatStreamEvent[]): ChatState {
    for (const event of events) {
      this.apply(event);
    }
    return this.state;
  }

  markToolAcknowledged(callId: string): ChatState {
    this.state = markToolAcknowledged(this.state, callId);
    return this.state;
  }

  setHighlight(seq: number | null): ChatState {
    if (this.state.highlightSeq !== seq) {
      this.state = { ...this.state, highlightSeq: seq };
    }
    return this.state;
  }

  snapshot(): ChatBuilderSnapshot {
    return {
      version: 1,
      state: cloneState(this.state),
      appliedSeqs: [...this.appliedSeqs].sort((a, b) => a - b),
    };
  }

  /** Restore builder cursor for crash/reconnect recovery. */
  restore(snapshot: ChatBuilderSnapshot): ChatState {
    if (snapshot.version !== 1) {
      throw new Error(`unsupported snapshot version: ${snapshot.version}`);
    }
    this.state = cloneState(snapshot.state);
    this.appliedSeqs.clear();
    for (const seq of snapshot.appliedSeqs) {
      this.appliedSeqs.add(seq);
    }
    return this.state;
  }

  reset(initial: ChatState = INITIAL_CHAT_STATE): ChatState {
    this.state = cloneState(initial);
    this.appliedSeqs.clear();
    return this.state;
  }

  getAppliedSeqs(): readonly number[] {
    return [...this.appliedSeqs].sort((a, b) => a - b);
  }

  /** Ensure an agent message shell exists without consuming an event seq. */
  ensureStream(streamId: string, eventSeq: number): ChatState {
    this.state = ensureAgentMessage(this.state, streamId, eventSeq);
    return this.state;
  }

  /** Rebuild from snapshot then replay only events not yet applied. */
  recover(snapshot: ChatBuilderSnapshot, events: readonly ChatStreamEvent[]): ChatState {
    this.restore(snapshot);
    for (const event of events) {
      this.apply(event);
    }
    return this.state;
  }
}

function applyMessageStart(state: ChatState, event: MessageStartEvent): ChatState {
  const existing = findAgentMessage(state.messages, event.streamId);
  if (existing) {
    if (existing.status === "completed") {
      return state;
    }
    return {
      ...state,
      activeStreamId: event.streamId,
      phase: derivePhase(existing),
    };
  }

  const agent: AgentMessage = {
    id: event.messageId ?? event.streamId,
    streamId: event.streamId,
    role: "agent",
    segments: [],
    status: "streaming",
    startSeq: event.seq,
    endSeq: null,
    errorMessage: null,
  };

  return {
    ...state,
    messages: [...state.messages, agent],
    activeStreamId: event.streamId,
    phase: "streaming",
  };
}

function ensureAgentMessage(state: ChatState, streamId: string, eventSeq: number): ChatState {
  if (findAgentMessage(state.messages, streamId)) {
    return state;
  }
  const startSeq = eventSeq > 1 ? eventSeq - 1 : 0;
  return applyMessageStart(state, {
    type: "MESSAGE_START",
    seq: startSeq,
    streamId,
  });
}

function applyToken(state: ChatState, event: TokenEvent): ChatState {
  let next = ensureAgentMessage(state, event.streamId, event.seq);
  const existing = findAgentMessage(next.messages, event.streamId);
  if (!existing || existing.status === "completed") {
    return state;
  }

  const segments = existing.segments.slice();
  const activeText = lastTextSegment(segments);

  if (activeText && !activeText.frozen) {
    if (event.seq <= activeText.endSeq) {
      return state;
    }
    const idx = segments.lastIndexOf(activeText);
    segments[idx] = {
      ...activeText,
      text: activeText.text + event.text,
      endSeq: event.seq,
    };
  } else {
    if (segments.some((s) => s.kind === "text" && s.startSeq === event.seq)) {
      return state;
    }
    segments.push({
      kind: "text",
      id: textSegmentId(event.streamId, event.seq),
      streamId: event.streamId,
      text: event.text,
      startSeq: event.seq,
      endSeq: event.seq,
      frozen: false,
    });
  }

  const agent: AgentMessage = {
    ...existing,
    segments,
    status: "streaming",
  };

  return {
    ...next,
    messages: replaceAgentMessage(next.messages, event.streamId, agent),
    activeStreamId: event.streamId,
    phase: derivePhase(agent),
  };
}

function applyToolCall(state: ChatState, event: ToolCallEvent): ChatState {
  let next = ensureAgentMessage(state, event.streamId, event.seq);
  const existing = findAgentMessage(next.messages, event.streamId);
  if (!existing || existing.status === "completed") {
    return state;
  }

  const segments: StreamSegment[] = [...existing.segments];
  if (findToolSegment(segments, event.callId)) {
    return state;
  }

  const activeText = lastTextSegment(segments);
  if (activeText && !activeText.frozen) {
    const idx = segments.lastIndexOf(activeText);
    segments[idx] = { ...activeText, frozen: true };
  }

  segments.push({
    kind: "tool_call",
    id: event.callId,
    callId: event.callId,
    streamId: event.streamId,
    toolName: event.toolName,
    args: event.args,
    result: null,
    status: "pending_ack",
    seq: event.seq,
    resultSeq: null,
  });

  const agent: AgentMessage = {
    ...existing,
    segments,
    status: "streaming",
  };

  return {
    ...next,
    messages: replaceAgentMessage(next.messages, event.streamId, agent),
    activeStreamId: event.streamId,
    phase: "waiting_for_tool_result",
  };
}

function applyToolResult(state: ChatState, event: ToolResultEvent): ChatState {
  const existing = findAgentMessage(state.messages, event.streamId);
  if (!existing) {
    return state;
  }

  const tool = findToolSegment(existing.segments, event.callId);
  if (!tool) {
    return state;
  }
  if (tool.status === "completed" && tool.resultSeq === event.seq) {
    return state;
  }

  const segments = existing.segments.map((seg) => {
    if (seg.kind === "tool_call" && seg.callId === event.callId) {
      return {
        ...seg,
        result: event.result,
        status: "completed" as const,
        resultSeq: event.seq,
      };
    }
    return seg;
  });

  const agent: AgentMessage = {
    ...existing,
    segments,
    status: "streaming",
  };

  return {
    ...state,
    messages: replaceAgentMessage(state.messages, event.streamId, agent),
    activeStreamId: event.streamId,
    phase: derivePhase(agent),
  };
}

function applyMessageEnd(state: ChatState, event: MessageEndEvent): ChatState {
  const existing = findAgentMessage(state.messages, event.streamId);
  if (!existing || existing.status === "completed") {
    return state;
  }

  const agent: AgentMessage = {
    ...existing,
    status: "completed",
    endSeq: event.seq,
  };

  return {
    ...state,
    messages: replaceAgentMessage(state.messages, event.streamId, agent),
    phase: "completed",
    activeStreamId: null,
  };
}

export function markToolAcknowledged(state: ChatState, callId: string): ChatState {
  let changed = false;
  const messages = state.messages.map((msg) => {
    if (msg.role !== "agent") {
      return msg;
    }
    const segments = msg.segments.map((seg) => {
      if (seg.kind === "tool_call" && seg.callId === callId && seg.status === "pending_ack") {
        changed = true;
        return { ...seg, status: "waiting_result" as const };
      }
      return seg;
    });
    return changed ? { ...msg, segments } : msg;
  });

  if (!changed) {
    return state;
  }

  const active =
    state.activeStreamId !== null ? findAgentMessage(messages, state.activeStreamId) : null;

  return {
    ...state,
    messages,
    phase: derivePhase(active),
  };
}

export function createUserMessage(content: string, id: string, sentAt = Date.now()): ChatState {
  return {
    ...INITIAL_CHAT_STATE,
    messages: [{ id, role: "user", content, sentAt }],
    phase: "idle",
  };
}

export function setChatHighlight(state: ChatState, seq: number | null): ChatState {
  if (state.highlightSeq === seq) {
    return state;
  }
  return { ...state, highlightSeq: seq };
}

export function resetChatState(): ChatState {
  return INITIAL_CHAT_STATE;
}

/** Map wire protocol messages into chat stream events. */
export function serverMessageToChatEvent(message: ServerMessage): ChatStreamEvent | null {
  switch (message.type) {
    case "TOKEN":
      return {
        type: "TOKEN",
        seq: message.seq,
        streamId: message.stream_id,
        text: message.text,
      };
    case "TOOL_CALL":
      return {
        type: "TOOL_CALL",
        seq: message.seq,
        streamId: message.stream_id,
        callId: message.call_id,
        toolName: message.tool_name,
        args: message.args,
      };
    case "TOOL_RESULT":
      return {
        type: "TOOL_RESULT",
        seq: message.seq,
        streamId: message.stream_id,
        callId: message.call_id,
        result: message.result,
      };
    case "STREAM_END":
      return {
        type: "MESSAGE_END",
        seq: message.seq,
        streamId: message.stream_id,
      };
    default:
      return null;
  }
}

/**
 * Adapter: auto-insert MESSAGE_START on first stream event per stream_id.
 */
export function reduceChatState(state: ChatState, message: ServerMessage): ChatState {
  const event = serverMessageToChatEvent(message);
  if (!event) {
    if (message.type === "ERROR" && state.activeStreamId) {
      const existing = findAgentMessage(state.messages, state.activeStreamId);
      if (!existing) {
        return state;
      }
      return {
        ...state,
        messages: replaceAgentMessage(state.messages, state.activeStreamId, {
          ...existing,
          status: "error",
          errorMessage: message.message,
        }),
        phase: "completed",
        activeStreamId: null,
      };
    }
    return state;
  }

  const builder = new ChatStateBuilder(state);
  const streamId = event.streamId;
  const hasAgent = findAgentMessage(state.messages, streamId);

  if (!hasAgent) {
    builder.ensureStream(streamId, event.seq);
  }

  builder.apply(event);
  return builder.getState();
}

export function chatEventsFromServerMessages(messages: readonly ServerMessage[]): ChatStreamEvent[] {
  const events: ChatStreamEvent[] = [];
  const startedStreams = new Set<string>();

  for (const message of messages) {
    const event = serverMessageToChatEvent(message);
    if (!event) {
      continue;
    }
    if (!startedStreams.has(event.streamId)) {
      events.push({
        type: "MESSAGE_START",
        seq: event.seq,
        streamId: event.streamId,
      });
      startedStreams.add(event.streamId);
    }
    events.push(event);
  }

  return events;
}
