import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProtocolEngine } from "../protocol-engine.js";
import type { ServerMessage } from "../types.js";
import { ping, resetSeqCounter, streamEnd, token, toolCall, toolResult } from "./helpers.js";

function createEngine() {
  const events: ServerMessage[] = [];
  const duplicates: ServerMessage[] = [];
  const engine = new ProtocolEngine({
    onEvent: (event) => events.push(event),
    onDuplicate: (event) => duplicates.push(event),
  });
  return { engine, events, duplicates };
}

describe("ProtocolEngine", () => {
  beforeEach(() => {
    resetSeqCounter(0);
  });

  describe("in-order processing", () => {
    it("processes sequential events immediately", () => {
      const { engine, events } = createEngine();
      const t1 = token("Hello ", { seq: 1 });
      const t2 = token("world", { seq: 2 });

      const r1 = engine.receive(t1);
      expect(r1.action).toBe("processed");
      expect(r1.processed).toEqual([t1]);

      const r2 = engine.receive(t2);
      expect(r2.action).toBe("processed");
      expect(r2.processed).toEqual([t2]);

      expect(events).toEqual([t1, t2]);
      expect(engine.getLastProcessedSeq()).toBe(2);
    });

    it("handles a full stream lifecycle in order", () => {
      const { engine, events } = createEngine();
      const messages = [
        token("Based ", { seq: 1 }),
        token("on data ", { seq: 2 }),
        toolCall({ seq: 3, call_id: "tc_1" }),
        toolResult({ seq: 4, call_id: "tc_1" }),
        token("result ", { seq: 5 }),
        streamEnd({ seq: 6 }),
        ping({ seq: 7 }),
      ];

      for (const msg of messages) {
        engine.receive(msg);
      }

      expect(events).toEqual(messages);
      expect(engine.getLastProcessedSeq()).toBe(7);
    });
  });

  describe("out-of-order delivery", () => {
    it("buffers until the gap is filled", () => {
      const { engine, events } = createEngine();
      const t3 = token("three", { seq: 3 });
      const t1 = token("one", { seq: 1 });
      const t2 = token("two", { seq: 2 });

      expect(engine.receive(t3).action).toBe("buffered");
      expect(events).toEqual([]);
      expect(engine.getState().bufferedSeqs).toEqual([3]);

      expect(engine.receive(t1).action).toBe("processed");
      expect(engine.receive(t2).action).toBe("processed");

      expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
      expect(engine.getState().bufferedCount).toBe(0);
    });

    it("processes a fully reversed batch once complete", () => {
      const { engine, events } = createEngine();
      const reversed = [5, 4, 3, 2, 1].map((seq) => token(`t${seq}`, { seq }));

      for (const msg of reversed) {
        const result = engine.receive(msg);
        if (msg.seq === 1) {
          expect(result.action).toBe("processed");
          expect(result.processed.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
        } else {
          expect(result.action).toBe("buffered");
        }
      }

      expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
    });

    it("drains multiple contiguous buffered events in one receive", () => {
      const { engine, events } = createEngine();
      engine.receive(token("b", { seq: 2 }));
      engine.receive(token("c", { seq: 3 }));

      const result = engine.receive(token("a", { seq: 1 }));
      expect(result.processed.map((e) => e.seq)).toEqual([1, 2, 3]);
      expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
    });

    it("leaves later gap buffered after partial drain", () => {
      const { engine, events } = createEngine();
      engine.receive(token("a", { seq: 1 }));
      engine.receive(token("c", { seq: 3 }));
      engine.receive(token("e", { seq: 5 }));

      engine.receive(token("b", { seq: 2 }));

      expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
      expect(engine.getState().bufferedSeqs).toEqual([5]);
      expect(engine.getLastProcessedSeq()).toBe(3);
    });
  });

  describe("deduplication", () => {
    it("drops duplicate after processing", () => {
      const { engine, events, duplicates } = createEngine();
      const t1 = token("hi", { seq: 1 });

      engine.receive(t1);
      const dup = engine.receive(t1);

      expect(dup.action).toBe("duplicate");
      expect(dup.processed).toEqual([]);
      expect(events).toHaveLength(1);
      expect(duplicates).toHaveLength(1);
      expect(engine.getLastProcessedSeq()).toBe(1);
    });

    it("drops duplicate while still buffered", () => {
      const { engine, events, duplicates } = createEngine();
      const t2 = token("two", { seq: 2 });

      engine.receive(t2);
      const dup = engine.receive(t2);

      expect(dup.action).toBe("duplicate");
      expect(events).toEqual([]);
      expect(duplicates).toHaveLength(1);
      expect(engine.getState().bufferedSeqs).toEqual([2]);
    });

    it("drops chaos duplicate that arrives after partial processing", () => {
      const { engine, events } = createEngine();
      engine.receive(token("a", { seq: 1 }));
      engine.receive(token("c", { seq: 3 }));
      engine.receive(token("b", { seq: 2 }));

      expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);

      const dup = engine.receive(token("dup", { seq: 2 }));
      expect(dup.action).toBe("duplicate");
      expect(events).toHaveLength(3);
    });
  });

  describe("resume and replay", () => {
    it("exposes highest processed seq as resume cursor", () => {
      const { engine } = createEngine();
      engine.receive(token("a", { seq: 1 }));
      engine.receive(token("b", { seq: 2 }));

      expect(engine.getLastProcessedSeq()).toBe(2);
      expect(engine.getResumeLastSeq()).toBe(2);
    });

    it("does not advance resume cursor for received-but-buffered events", () => {
      const { engine } = createEngine();
      engine.receive(token("b", { seq: 2 }));

      expect(engine.getState().highestReceivedSeq).toBe(2);
      expect(engine.getLastProcessedSeq()).toBe(0);
      expect(engine.getResumeLastSeq()).toBe(0);
    });

    it("replays missed events after simulated reconnect without duplication", () => {
      const { engine, events } = createEngine();

      engine.receive(token("a", { seq: 1 }));
      engine.receive(token("b", { seq: 2 }));
      engine.receive(token("c", { seq: 3 }));

      const resumeSeq = engine.getLastProcessedSeq();
      expect(resumeSeq).toBe(3);

      // Simulate disconnect after processing through seq 2 only
      const engine2Events: ServerMessage[] = [];
      const engine2 = new ProtocolEngine({
        onEvent: (e) => engine2Events.push(e),
      });

      engine2.receive(token("a", { seq: 1 }));
      engine2.receive(token("b", { seq: 2 }));
      expect(engine2.getLastProcessedSeq()).toBe(2);

      // Reconnect: RESUME last_seq=2, server replays 3+
      engine2.beginReplay();
      const replayed = [
        token("c", { seq: 3 }),
        token("d", { seq: 4 }),
        streamEnd({ seq: 5 }),
      ];

      for (const msg of replayed) {
        engine2.receive(msg);
      }
      engine2.endReplay();

      expect(engine2.getState().isReplaying).toBe(false);
      expect(engine2Events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
      expect(engine2.getLastProcessedSeq()).toBe(5);

      // Re-delivered replay events are deduped
      const dup = engine2.receive(token("c", { seq: 3 }));
      expect(dup.action).toBe("duplicate");
      expect(engine2Events).toHaveLength(5);
    });

    it("deduplicates replay overlapping with pre-disconnect buffer", () => {
      const { engine, events } = createEngine();

      engine.receive(token("a", { seq: 1 }));
      engine.receive(token("c", { seq: 3 })); // buffered — not processed
      expect(engine.getLastProcessedSeq()).toBe(1);

      engine.beginReplay();
      engine.receive(token("b", { seq: 2 }));
      engine.receive(token("c", { seq: 3 })); // replayed copy
      engine.endReplay();

      expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
      expect(engine.getLastProcessedSeq()).toBe(3);
      expect(engine.getState().bufferedCount).toBe(0);
    });

    it("flush drains remaining contiguous buffer without new arrivals", () => {
      const { engine, events } = createEngine();
      engine.receive(token("a", { seq: 1 }));
      engine.receive(token("c", { seq: 3 }));
      engine.receive(token("b", { seq: 2 }));

      expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);

      engine.receive(token("e", { seq: 5 }));
      expect(engine.getLastProcessedSeq()).toBe(3);

      const flushed = engine.flush();
      expect(flushed).toEqual([]);
      expect(engine.getState().bufferedSeqs).toEqual([5]);

      engine.receive(token("d", { seq: 4 }));
      expect(engine.getLastProcessedSeq()).toBe(5);

      const flushed2 = engine.flush();
      expect(flushed2).toEqual([]);
      expect(engine.getState().bufferedCount).toBe(0);
    });
  });

  describe("rapid tool calls and interleaved events", () => {
    it("preserves seq order for back-to-back tool calls", () => {
      const { engine, events } = createEngine();
      const messages = [
        token("start ", { seq: 1 }),
        toolCall({ seq: 2, call_id: "tc_a" }),
        toolCall({ seq: 3, call_id: "tc_b" }),
        toolResult({ seq: 4, call_id: "tc_a" }),
        toolResult({ seq: 5, call_id: "tc_b" }),
        token("end", { seq: 6 }),
      ];

      for (const msg of messages) {
        engine.receive(msg);
      }

      expect(events).toEqual(messages);
    });

    it("reorders out-of-order tool call and result correctly", () => {
      const { engine, events } = createEngine();
      const call = toolCall({ seq: 2, call_id: "tc_1" });
      const result = toolResult({ seq: 3, call_id: "tc_1" });

      engine.receive(result);
      engine.receive(token("a", { seq: 1 }));
      engine.receive(call);

      expect(events.map((e) => e.type)).toEqual(["TOKEN", "TOOL_CALL", "TOOL_RESULT"]);
    });
  });

  describe("reset and lifecycle", () => {
    it("reset clears buffers and seq tracking for a new turn", () => {
      const { engine, events } = createEngine();
      engine.receive(token("a", { seq: 1 }));
      engine.receive(token("c", { seq: 3 }));
      engine.beginReplay();

      engine.reset();
      events.length = 0;

      expect(engine.getLastProcessedSeq()).toBe(0);
      expect(engine.getState()).toMatchObject({
        highestReceivedSeq: 0,
        bufferedCount: 0,
        processedCount: 0,
        isReplaying: false,
        isPaused: false,
      });

      const t1 = token("fresh", { seq: 1 });
      engine.receive(t1);
      expect(events).toEqual([t1]);
    });

    it("pause rejects new events until resumed", () => {
      const { engine, events } = createEngine();
      engine.receive(token("a", { seq: 1 }));
      engine.pause();

      const rejected = engine.receive(token("b", { seq: 2 }));
      expect(rejected.action).toBe("invalid");
      expect(events).toHaveLength(1);

      engine.resume();
      engine.receive(token("b", { seq: 2 }));
      expect(events).toHaveLength(2);
    });
  });

  describe("invalid input", () => {
    it("rejects malformed messages without throwing", () => {
      const { engine, events } = createEngine();
      const onEvent = vi.fn();
      const strict = new ProtocolEngine({ onEvent });

      expect(strict.receive(null).action).toBe("invalid");
      expect(strict.receive({ type: "TOKEN", seq: 0, text: "x", stream_id: "s" }).action).toBe(
        "invalid",
      );
      expect(onEvent).not.toHaveBeenCalled();
      expect(events).toEqual([]);
    });
  });

  describe("getState", () => {
    it("reflects received vs processed divergence under reordering", () => {
      const { engine } = createEngine();
      engine.receive(token("c", { seq: 3 }));
      engine.receive(token("b", { seq: 2 }));

      const state = engine.getState();
      expect(state.highestReceivedSeq).toBe(3);
      expect(state.highestProcessedSeq).toBe(0);
      expect(state.nextExpectedSeq).toBe(1);
      expect(state.bufferedSeqs).toEqual([2, 3]);
      expect(state.bufferedCount).toBe(2);
    });

    it("updates processedCount as events drain", () => {
      const { engine } = createEngine();
      engine.receive(token("a", { seq: 1 }));
      engine.receive(token("b", { seq: 2 }));

      expect(engine.getState().processedCount).toBe(2);
    });
  });

  describe("determinism", () => {
    it("produces identical output for the same chaotic arrival permutation", () => {
      const messages = [1, 2, 3, 4, 5].map((seq) => token(`t${seq}`, { seq }));
      const permutations: number[][] = [
        [1, 2, 3, 4, 5],
        [5, 4, 3, 2, 1],
        [2, 4, 1, 5, 3],
        [3, 1, 4, 2, 5],
      ];

      const outputs = permutations.map((order) => {
        const collected: ServerMessage[] = [];
        const engine = new ProtocolEngine({
          onEvent: (e) => collected.push(e),
        });
        for (const idx of order) {
          engine.receive(messages[idx - 1]!);
        }
        return collected.map((e) => ({ seq: e.seq, text: e.type === "TOKEN" ? e.text : e.type }));
      });

      for (let i = 1; i < outputs.length; i++) {
        expect(outputs[i]).toEqual(outputs[0]);
      }
    });
  });
});
