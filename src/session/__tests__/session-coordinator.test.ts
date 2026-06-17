import { beforeEach, describe, expect, it } from "vitest";
import { SessionCoordinator } from "../../session/session-coordinator.js";
import { chatStore } from "../../stores/chat-store.js";
import { protocolStore } from "../../stores/protocol-store.js";
import { traceStore } from "../../stores/trace-store.js";
import { contextStore } from "../../stores/context-store.js";
import { connectionStore } from "../../stores/connection-store.js";
import { resetAllStores } from "../../stores/index.js";
import { token, toolCall, toolResult, streamEnd } from "../../test/message-fixtures.js";

describe("SessionCoordinator", () => {
  beforeEach(() => {
    resetAllStores();
  });
  it("routes processed events into stores", () => {
    const coordinator = new SessionCoordinator();
    coordinator.submitUserMessage("hello", "u_1");

    coordinator.ingest(token("Hi ", { seq: 1 }));
    coordinator.ingest(token("there", { seq: 2 }));
    coordinator.ingest(streamEnd({ seq: 3 }));

    const chat = chatStore.getState();
    expect(chat.messages).toHaveLength(2);
    expect(protocolStore.getState().highestProcessedSeq).toBe(3);
    expect(traceStore.getState().entries.some((e) => e.kind === "token_batch")).toBe(true);
  });

  it("supports replay without duplicating chat state", () => {
    const coordinator = new SessionCoordinator();
    coordinator.submitUserMessage("test", "u_1");

    coordinator.ingest(token("a", { seq: 1 }));
    coordinator.ingest(token("b", { seq: 2 }));
    const resumeSeq = coordinator.getResumeLastSeq();

    coordinator.beginReplay();
    coordinator.ingest(token("c", { seq: 3 }));
    coordinator.ingest(token("c", { seq: 3 }));
    coordinator.endReplay();

    expect(resumeSeq).toBe(2);
    expect(protocolStore.getState().highestProcessedSeq).toBe(3);
    expect(protocolStore.getState().duplicateCount).toBeGreaterThanOrEqual(1);

    const agent = chatStore.getState().messages.find((m) => m.role === "agent");
    if (agent?.role === "agent" && agent.segments[0]?.kind === "text") {
      expect(agent.segments[0].text).toBe("abc");
    }
  });

  it("stores large context outside zustand payload", () => {
    const coordinator = new SessionCoordinator();
    const bigData: Record<string, unknown> = { key: "x".repeat(500_000) };

    coordinator.ingest({
      type: "CONTEXT_SNAPSHOT",
      seq: 1,
      context_id: "ctx_1",
      data: bigData,
    });

    const ref = contextStore.getState().histories["ctx_1"]?.snapshots[0]?.dataRef;
    expect(ref).toBeDefined();
    expect(contextStore.getState().histories["ctx_1"]?.snapshots[0]?.byteSize).toBeGreaterThan(500_000);

    const data = coordinator.getSnapshotData(ref!);
    expect(data).not.toBeNull();
    expect(Object.keys(data!).length).toBeGreaterThan(0);
  });

  it("tracks tool ack lifecycle", () => {
    const coordinator = new SessionCoordinator();
    coordinator.ingest(token("x", { seq: 1 }));
    coordinator.ingest(toolCall({ seq: 2, call_id: "tc_x" }));

    expect(coordinator.getToolCallsNeedingAck()).toEqual(["tc_x"]);
    coordinator.acknowledgeToolRender("tc_x");
    expect(coordinator.getToolCallsNeedingAck()).toEqual([]);

    coordinator.ingest(toolResult({ seq: 3, call_id: "tc_x" }));
    const agent = chatStore.getState().messages[0];
    if (agent?.role === "agent") {
      const tool = agent.segments.find((s) => s.kind === "tool_call");
      if (tool?.kind === "tool_call") {
        expect(tool.status).toBe("completed");
      }
    }
  });

  it("sets connection phase during replay", () => {
    const coordinator = new SessionCoordinator();
    coordinator.beginReplay();
    expect(connectionStore.getState().phase).toBe("resuming");
    coordinator.endReplay();
    expect(connectionStore.getState().phase).toBe("connected");
  });

  it("handles out-of-order events through protocol engine", () => {
    const coordinator = new SessionCoordinator();
    coordinator.ingest(token("c", { seq: 3 }));
    coordinator.ingest(token("a", { seq: 1 }));
    coordinator.ingest(token("b", { seq: 2 }));

    const agent = chatStore.getState().messages[0];
    if (agent?.role === "agent" && agent.segments[0]?.kind === "text") {
      expect(agent.segments[0].text).toBe("abc");
    }
  });

  it("resets all stores on submitUserMessage", () => {
    const coordinator = new SessionCoordinator();
    coordinator.ingest(token("old", { seq: 1 }));
    coordinator.ingest(streamEnd({ seq: 2 }));

    coordinator.submitUserMessage("new turn", "u_2");

    expect(protocolStore.getState().highestProcessedSeq).toBe(0);
    expect(chatStore.getState().messages).toHaveLength(1);
    expect(chatStore.getState().messages[0]?.role).toBe("user");
  });
});
