import { beforeEach, describe, expect, it } from "vitest";
import {
  ChatStateBuilder,
  chatEventsFromServerMessages,
  createUserMessage,
  markToolAcknowledged,
  reduceChatState,
  serverMessageToChatEvent,
} from "../chat-state-builder.js";
import { INITIAL_CHAT_STATE } from "../types.js";
import {
  applyAll,
  chatToken,
  chatToolCall,
  chatToolResult,
  messageEnd,
  messageStart,
  resetChatEventSeq,
} from "./chat-event-fixtures.js";
import { token, toolCall, toolResult, streamEnd } from "../../../test/message-fixtures.js";

function agentOf(state: ReturnType<ChatStateBuilder["getState"]>, streamId = "s_01") {
  return state.messages.find((m) => m.role === "agent" && m.streamId === streamId) ?? null;
}

describe("ChatStateBuilder", () => {
  beforeEach(() => {
    resetChatEventSeq(0);
  });

  describe("MESSAGE_START + TOKEN", () => {
    it("creates an empty agent shell on MESSAGE_START", () => {
      const builder = new ChatStateBuilder();
      builder.apply(messageStart("s_01", { seq: 1 }));

      const agent = agentOf(builder.getState());
      expect(agent?.role).toBe("agent");
      if (agent?.role === "agent") {
        expect(agent.segments).toEqual([]);
        expect(agent.status).toBe("streaming");
      }
      expect(builder.getState().phase).toBe("streaming");
    });

    it("accumulates tokens incrementally into one text segment", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("Hello ", "s_01", { seq: 2 }),
        chatToken("world", "s_01", { seq: 3 }),
      ]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent") {
        expect(agent.segments).toHaveLength(1);
        const seg = agent.segments[0];
        if (seg?.kind === "text") {
          expect(seg.text).toBe("Hello world");
          expect(seg.frozen).toBe(false);
        }
      }
    });

    it("auto-starts message on TOKEN without explicit MESSAGE_START", () => {
      const builder = new ChatStateBuilder();
      builder.apply(chatToken("solo", "s_01", { seq: 1 }));

      expect(agentOf(builder.getState())).not.toBeNull();
    });
  });

  describe("tool interruptions", () => {
    it("freezes text and inserts tool card at boundary", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("rev ", "s_01", { seq: 2 }),
        chatToolCall({ seq: 3, callId: "tc_1" }),
      ]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent") {
        expect(agent.segments).toHaveLength(2);
        expect(agent.segments[0]?.kind).toBe("text");
        if (agent.segments[0]?.kind === "text") {
          expect(agent.segments[0].text).toBe("rev ");
          expect(agent.segments[0].frozen).toBe(true);
        }
        expect(agent.segments[1]?.kind).toBe("tool_call");
      }
      expect(builder.getState().phase).toBe("waiting_for_tool_result");
    });

    it("resumes in a new text segment after TOOL_RESULT", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("a", "s_01", { seq: 2 }),
        chatToolCall({ seq: 3, callId: "tc_1" }),
        chatToolResult({ seq: 4, callId: "tc_1", result: { v: "1" } }),
        chatToken("b", "s_01", { seq: 5 }),
      ]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent") {
        const texts = agent.segments.filter((s) => s.kind === "text");
        expect(texts).toHaveLength(2);
        if (texts[0]?.kind === "text" && texts[1]?.kind === "text") {
          expect(texts[0].text).toBe("a");
          expect(texts[1].text).toBe("b");
        }
        const tool = agent.segments.find((s) => s.kind === "tool_call");
        if (tool?.kind === "tool_call") {
          expect(tool.status).toBe("completed");
          expect(tool.result).toEqual({ v: "1" });
        }
      }
    });

    it("supports rapid sequential tool calls", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("x", "s_01", { seq: 2 }),
        chatToolCall({ seq: 3, callId: "tc_a" }),
        chatToolCall({ seq: 4, callId: "tc_b" }),
        chatToolResult({ seq: 5, callId: "tc_a" }),
        chatToolResult({ seq: 6, callId: "tc_b" }),
        chatToken("y", "s_01", { seq: 7 }),
      ]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent") {
        const tools = agent.segments.filter((s) => s.kind === "tool_call");
        expect(tools).toHaveLength(2);
        expect(tools.every((t) => t.kind === "tool_call" && t.status === "completed")).toBe(true);
      }
    });

    it("supports tool call before any tokens", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToolCall({ seq: 2, callId: "tc_first" }),
        chatToolResult({ seq: 3, callId: "tc_first" }),
        chatToken("after", "s_01", { seq: 4 }),
      ]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent") {
        expect(agent.segments[0]?.kind).toBe("tool_call");
        expect(agent.segments[1]?.kind).toBe("text");
      }
    });
  });

  describe("MESSAGE_END", () => {
    it("marks message completed and clears active stream", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("done", "s_01", { seq: 2 }),
        messageEnd("s_01", { seq: 3 }),
      ]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent") {
        expect(agent.status).toBe("completed");
        expect(agent.endSeq).toBe(3);
      }
      expect(builder.getState().activeStreamId).toBeNull();
      expect(builder.getState().phase).toBe("completed");
    });

    it("ignores tokens after MESSAGE_END", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("done", "s_01", { seq: 2 }),
        messageEnd("s_01", { seq: 3 }),
        chatToken("late", "s_01", { seq: 4 }),
      ]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent" && agent.segments[0]?.kind === "text") {
        expect(agent.segments[0].text).toBe("done");
      }
      expect(builder.getAppliedSeqs()).toEqual([1, 2, 3, 4]);
    });
  });

  describe("idempotency and replay", () => {
    it("ignores duplicate events by seq", () => {
      const builder = new ChatStateBuilder();
      const t = chatToken("once", "s_01", { seq: 2 });
      applyAll(builder, [messageStart("s_01", { seq: 1 }), t, t]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent" && agent.segments[0]?.kind === "text") {
        expect(agent.segments[0].text).toBe("once");
      }
    });

    it("build() is deterministic for the same event stream", () => {
      const events = [
        messageStart("s_01", { seq: 1 }),
        chatToken("a", "s_01", { seq: 2 }),
        chatToolCall({ seq: 3, callId: "tc_1" }),
        chatToolResult({ seq: 4, callId: "tc_1" }),
        chatToken("b", "s_01", { seq: 5 }),
        messageEnd("s_01", { seq: 6 }),
      ];

      const a = new ChatStateBuilder().build(events).messages;
      const b = new ChatStateBuilder().build(events).messages;
      expect(a).toEqual(b);
    });

    it("recover() replays only new events after snapshot", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("ab", "s_01", { seq: 2 }),
      ]);
      const snap = builder.snapshot();

      const recovered = new ChatStateBuilder();
      recovered.recover(snap, [
        chatToken("ab", "s_01", { seq: 2 }),
        chatToken("c", "s_01", { seq: 3 }),
        messageEnd("s_01", { seq: 4 }),
      ]);

      const agent = agentOf(recovered.getState());
      if (agent?.role === "agent" && agent.segments[0]?.kind === "text") {
        expect(agent.segments[0].text).toBe("abc");
      }
      expect(agent?.role === "agent" ? agent.status : null).toBe("completed");
    });
  });

  describe("snapshots", () => {
    it("restore() rehydrates state and applied seq cursor", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("hi", "s_01", { seq: 2 }),
        chatToolCall({ seq: 3, callId: "tc_wait" }),
      ]);
      builder.markToolAcknowledged("tc_wait");

      const snap = builder.snapshot();
      const restored = new ChatStateBuilder();
      restored.restore(snap);

      expect(restored.getState()).toEqual(snap.state);
      expect(restored.getAppliedSeqs()).toEqual([1, 2, 3]);

      restored.apply(chatToolCall({ seq: 3, callId: "tc_wait" }));
      const agentAfter = agentOf(restored.getState());
      if (agentAfter?.role === "agent") {
        expect(agentAfter.segments).toHaveLength(2);
      }
    });

    it("throws on unsupported snapshot version", () => {
      const builder = new ChatStateBuilder();
      expect(() =>
        builder.restore({
          version: 2 as 1,
          state: INITIAL_CHAT_STATE,
          appliedSeqs: [],
        }),
      ).toThrow(/unsupported snapshot version/);
    });
  });

  describe("edge cases", () => {
    it("ignores TOOL_RESULT for unknown call_id", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("x", "s_01", { seq: 2 }),
        chatToolResult({ seq: 3, callId: "missing" }),
      ]);

      const agent = agentOf(builder.getState());
      expect(agent?.role === "agent" ? agent.segments : []).toHaveLength(1);
    });

    it("ignores duplicate TOOL_CALL for same call_id", () => {
      const builder = new ChatStateBuilder();
      const call = chatToolCall({ seq: 3, callId: "tc_dup" });
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("x", "s_01", { seq: 2 }),
        call,
        { ...call, seq: 4 },
      ]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent") {
        expect(agent.segments.filter((s) => s.kind === "tool_call")).toHaveLength(1);
      }
    });

    it("handles empty token text", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToken("", "s_01", { seq: 2 }),
        chatToken("a", "s_01", { seq: 3 }),
      ]);

      const agent = agentOf(builder.getState());
      if (agent?.role === "agent" && agent.segments[0]?.kind === "text") {
        expect(agent.segments[0].text).toBe("a");
      }
    });

    it("ignores MESSAGE_END for unknown stream", () => {
      const builder = new ChatStateBuilder();
      builder.apply(messageEnd("missing", { seq: 1 }));
      expect(builder.getState().messages).toHaveLength(0);
    });

    it("markToolAcknowledged transitions pending_ack to waiting_result", () => {
      let state = INITIAL_CHAT_STATE;
      const builder = new ChatStateBuilder(state);
      applyAll(builder, [
        messageStart("s_01", { seq: 1 }),
        chatToolCall({ seq: 2, callId: "tc_ack" }),
      ]);
      builder.markToolAcknowledged("tc_ack");

      const agentAfter = agentOf(builder.getState());
      if (agentAfter?.role === "agent") {
        const tool = agentAfter.segments.find((s) => s.kind === "tool_call");
        if (tool?.kind === "tool_call") {
          expect(tool.status).toBe("waiting_result");
        }
      }
    });

    it("reset() returns to initial state", () => {
      const builder = new ChatStateBuilder();
      applyAll(builder, [messageStart("s_01", { seq: 1 }), chatToken("x", "s_01", { seq: 2 })]);
      builder.reset();
      expect(builder.getState()).toEqual(INITIAL_CHAT_STATE);
      expect(builder.getAppliedSeqs()).toEqual([]);
    });
  });
});

describe("server message adapter", () => {
  it("maps TOKEN to chat TOKEN event", () => {
    const mapped = serverMessageToChatEvent(token("hi", { seq: 1, stream_id: "s_x" }));
    expect(mapped).toEqual({
      type: "TOKEN",
      seq: 1,
      streamId: "s_x",
      text: "hi",
    });
  });

  it("maps STREAM_END to MESSAGE_END", () => {
    const mapped = serverMessageToChatEvent(streamEnd({ seq: 9, stream_id: "s_x" }));
    expect(mapped?.type).toBe("MESSAGE_END");
  });

  it("reduceChatState remains compatible with wire protocol", () => {
    let state = INITIAL_CHAT_STATE;
    state = createUserMessage("hi", "u_1");
    state = reduceChatState(state, token("Hello ", { seq: 1 }));
    state = reduceChatState(state, token("world", { seq: 2 }));
    state = reduceChatState(state, toolCall({ seq: 3, call_id: "tc_1" }));
    state = markToolAcknowledged(state, "tc_1");
    state = reduceChatState(state, toolResult({ seq: 4, call_id: "tc_1" }));
    state = reduceChatState(state, streamEnd({ seq: 5 }));

    const agent = state.messages.find((m) => m.role === "agent");
    if (agent?.role === "agent") {
      expect(agent.status).toBe("completed");
      const text = agent.segments.find((s) => s.kind === "text");
      if (text?.kind === "text") {
        expect(text.text).toBe("Hello world");
      }
      expect(agent.segments.some((s) => s.kind === "tool_call")).toBe(true);
    }
  });

  it("chatEventsFromServerMessages inserts MESSAGE_START per stream", () => {
    const events = chatEventsFromServerMessages([
      token("a", { seq: 1, stream_id: "s_1" }),
      token("b", { seq: 2, stream_id: "s_1" }),
    ]);
    expect(events[0]?.type).toBe("MESSAGE_START");
    expect(events.filter((e) => e.type === "TOKEN")).toHaveLength(2);
  });
});
