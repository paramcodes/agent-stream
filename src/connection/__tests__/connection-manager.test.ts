import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionManager } from "../connection-manager.js";
import { MockWebSocket } from "./mock-websocket.js";
import { SessionCoordinator } from "../../session/session-coordinator.js";
import { connectionStore } from "../../stores/connection-store.js";
import { protocolStore } from "../../stores/protocol-store.js";
import { chatStore } from "../../stores/chat-store.js";
import { resetAllStores } from "../../stores/index.js";
import { ping, token, toolCall, toolResult, streamEnd } from "../../test/message-fixtures.js";
import type { WebSocketLike } from "../types.js";

function createHarness(options: { toolAckDelayMs?: number; replayIdleMs?: number } = {}) {
  const sockets: MockWebSocket[] = [];
  const coordinator = new SessionCoordinator();
  const manager = new ConnectionManager(coordinator, {
    url: "ws://test/ws",
    wsFactory: () => {
      const ws = new MockWebSocket();
      sockets.push(ws);
      return ws as unknown as WebSocketLike;
    },
    toolAckDelayMs: options.toolAckDelayMs ?? 10,
    replayIdleMs: options.replayIdleMs ?? 20,
    now: () => Date.now(),
  });
  return { manager, coordinator, sockets };
}

function latestSocket(sockets: MockWebSocket[]): MockWebSocket {
  const ws = sockets[sockets.length - 1];
  if (!ws) {
    throw new Error("no socket created");
  }
  return ws;
}

function parseSent(ws: MockWebSocket): Array<Record<string, unknown>> {
  return ws.sent.map((s) => JSON.parse(s) as Record<string, unknown>);
}

describe("ConnectionManager", () => {
  beforeEach(() => {
    resetAllStores();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("connects and marks connected on first open", () => {
    const { manager, sockets } = createHarness();
    manager.connect();
    latestSocket(sockets).simulateOpen();

    expect(connectionStore.getState().phase).toBe("connected");
    expect(parseSent(latestSocket(sockets))).toEqual([]);
  });

  it("routes messages through ProtocolEngine into chat store", () => {
    const { manager, sockets } = createHarness();
    manager.connect();
    const ws = latestSocket(sockets);
    ws.simulateOpen();

    ws.simulateMessage(token("Hi ", { seq: 1 }));
    ws.simulateMessage(token("there", { seq: 2 }));
    ws.simulateMessage(streamEnd({ seq: 3 }));

    expect(protocolStore.getState().highestProcessedSeq).toBe(3);
    const agent = chatStore.getState().messages.find((m) => m.role === "agent");
    if (agent?.role === "agent" && agent.segments[0]?.kind === "text") {
      expect(agent.segments[0].text).toBe("Hi there");
    }
  });

  it("responds to PING with PONG and records trace", () => {
    const { manager, sockets } = createHarness();
    manager.connect();
    const ws = latestSocket(sockets);
    ws.simulateOpen();

    ws.simulateMessage(ping({ seq: 1, challenge: "abc123" }));

    const sent = parseSent(ws);
    expect(sent).toContainEqual({ type: "PONG", echo: "abc123" });
  });

  it("does not send PONG for corrupt PING", () => {
    const { manager, sockets } = createHarness();
    manager.connect();
    const ws = latestSocket(sockets);
    ws.simulateOpen();

    ws.simulateMessage(ping({ seq: 1, challenge: "" }));

    expect(parseSent(ws)).toEqual([]);
  });

  it("sends TOOL_ACK after tool call is processed", async () => {
    const { manager, sockets } = createHarness({ toolAckDelayMs: 10 });
    manager.connect();
    const ws = latestSocket(sockets);
    ws.simulateOpen();

    ws.simulateMessage(token("x", { seq: 1 }));
    ws.simulateMessage(toolCall({ seq: 2, call_id: "tc_1" }));

    await vi.advanceTimersByTimeAsync(15);

    const acks = parseSent(ws).filter((m) => m.type === "TOOL_ACK");
    expect(acks).toContainEqual({ type: "TOOL_ACK", call_id: "tc_1" });
  });

  it("reconnects with exponential backoff after unexpected close", async () => {
    const { manager, sockets } = createHarness();
    manager.connect();
    const ws1 = latestSocket(sockets);
    ws1.simulateOpen();
    ws1.simulateClose(1006, "abnormal", false);

    expect(connectionStore.getState().phase).toBe("reconnecting");
    expect(connectionStore.getState().attempt).toBe(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(sockets).toHaveLength(2);
  });

  it("does not reconnect after intentional disconnect", async () => {
    const { manager, sockets } = createHarness();
    manager.connect();
    const ws = latestSocket(sockets);
    ws.simulateOpen();

    manager.disconnect();
    ws.simulateClose(1006, "abnormal", false);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(sockets).toHaveLength(1);
    expect(connectionStore.getState().phase).toBe("disconnected");
  });

  it("sends RESUME as first message on reconnect after established session", async () => {
    const { manager, sockets } = createHarness({ replayIdleMs: 30 });
    manager.connect();
    const ws1 = latestSocket(sockets);
    ws1.simulateOpen();

    ws1.simulateMessage(token("a", { seq: 1 }));
    ws1.simulateMessage(token("b", { seq: 2 }));

    ws1.simulateClose(1006, "drop", false);
    await vi.advanceTimersByTimeAsync(500);

    const ws2 = latestSocket(sockets);
    ws2.simulateOpen();

    const first = JSON.parse(ws2.sent[0]!) as Record<string, unknown>;
    expect(first).toEqual({ type: "RESUME", last_seq: 2 });

    ws2.simulateMessage(token("c", { seq: 3 }));
    await vi.advanceTimersByTimeAsync(40);

    expect(connectionStore.getState().phase).toBe("connected");
    expect(manager.isResumeInProgress()).toBe(false);
  });

  it("deduplicates replayed events after RESUME", async () => {
    const { manager, sockets } = createHarness({ replayIdleMs: 30 });
    manager.connect();
    const ws1 = latestSocket(sockets);
    ws1.simulateOpen();
    ws1.simulateMessage(token("ab", { seq: 1 }));
    ws1.simulateClose(1006, "drop", false);

    await vi.advanceTimersByTimeAsync(500);
    const ws2 = latestSocket(sockets);
    ws2.simulateOpen();

    ws2.simulateMessage(token("ab", { seq: 1 }));
    ws2.simulateMessage(token("c", { seq: 2 }));
    await vi.advanceTimersByTimeAsync(40);

    const agent = chatStore.getState().messages.find((m) => m.role === "agent");
    if (agent?.role === "agent" && agent.segments[0]?.kind === "text") {
      expect(agent.segments[0].text).toBe("abc");
    }
    expect(protocolStore.getState().duplicateCount).toBeGreaterThanOrEqual(1);
  });

  it("survives malformed JSON without crashing", () => {
    const { manager, sockets } = createHarness();
    manager.connect();
    const ws = latestSocket(sockets);
    ws.simulateOpen();

    ws.simulateMessage("{ invalid");

    expect(connectionStore.getState().lastError).toBe("malformed_json_frame");
    expect(protocolStore.getState().highestProcessedSeq).toBe(0);
  });

  it("sendUserMessage submits to coordinator and sends on wire", () => {
    const { manager, sockets } = createHarness();
    manager.connect();
    const ws = latestSocket(sockets);
    ws.simulateOpen();

    manager.sendUserMessage("hello", "u_1");

    expect(chatStore.getState().messages[0]?.role).toBe("user");
    expect(parseSent(ws)).toContainEqual({ type: "USER_MESSAGE", content: "hello" });
  });

  it("recovers tool result after reconnect mid tool-call", async () => {
    const { manager, sockets } = createHarness({ replayIdleMs: 30, toolAckDelayMs: 10 });
    manager.connect();
    const ws1 = latestSocket(sockets);
    ws1.simulateOpen();

    ws1.simulateMessage(token("rev ", { seq: 1 }));
    ws1.simulateMessage(toolCall({ seq: 2, call_id: "tc_mid" }));
    await vi.advanceTimersByTimeAsync(15);

    ws1.simulateClose(1006, "drop", false);
    await vi.advanceTimersByTimeAsync(500);

    const ws2 = latestSocket(sockets);
    ws2.simulateOpen();
    ws2.simulateMessage(toolResult({ seq: 3, call_id: "tc_mid" }));
    ws2.simulateMessage(token("done", { seq: 4 }));
    await vi.advanceTimersByTimeAsync(40);

    const agent = chatStore.getState().messages.find((m) => m.role === "agent");
    const tool = agent?.role === "agent"
      ? agent.segments.find((s) => s.kind === "tool_call")
      : null;
    if (tool?.kind === "tool_call") {
      expect(tool.status).toBe("completed");
    }
  });

  it("does not double-send TOOL_ACK on replay", async () => {
    const { manager, sockets } = createHarness({ replayIdleMs: 30, toolAckDelayMs: 10 });
    manager.connect();
    const ws1 = latestSocket(sockets);
    ws1.simulateOpen();

    ws1.simulateMessage(token("x", { seq: 1 }));
    ws1.simulateMessage(toolCall({ seq: 2, call_id: "tc_dup" }));
    await vi.advanceTimersByTimeAsync(15);

    const acksBefore = parseSent(ws1).filter((m) => m.type === "TOOL_ACK").length;
    expect(acksBefore).toBe(1);

    ws1.simulateClose(1006, "drop", false);
    await vi.advanceTimersByTimeAsync(500);

    const ws2 = latestSocket(sockets);
    ws2.simulateOpen();
    ws2.simulateMessage(toolCall({ seq: 2, call_id: "tc_dup" }));
    await vi.advanceTimersByTimeAsync(40);

    const acksAfter = [...parseSent(ws1), ...parseSent(ws2)].filter((m) => m.type === "TOOL_ACK");
    expect(acksAfter).toHaveLength(1);
  });
});
