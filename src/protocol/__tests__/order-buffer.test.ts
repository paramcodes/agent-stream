import { describe, expect, it } from "vitest";
import { OrderBuffer } from "../order-buffer.js";
import { token } from "./helpers.js";

describe("OrderBuffer", () => {
  it("starts empty", () => {
    const buffer = new OrderBuffer();
    expect(buffer.size()).toBe(0);
    expect(buffer.bufferedSeqs()).toEqual([]);
  });

  it("adds a single message", () => {
    const buffer = new OrderBuffer();
    const msg = token("hi", { seq: 1 });
    expect(buffer.add(msg)).toBe(true);
    expect(buffer.size()).toBe(1);
    expect(buffer.has(1)).toBe(true);
  });

  it("rejects duplicate seq in buffer", () => {
    const buffer = new OrderBuffer();
    const msg = token("hi", { seq: 1 });
    expect(buffer.add(msg)).toBe(true);
    expect(buffer.add(msg)).toBe(false);
    expect(buffer.size()).toBe(1);
  });

  it("drains contiguous run from next expected seq", () => {
    const buffer = new OrderBuffer();
    buffer.add(token("c", { seq: 3 }));
    buffer.add(token("a", { seq: 1 }));
    buffer.add(token("b", { seq: 2 }));

    const { messages, nextExpectedSeq } = buffer.drainFrom(1);
    expect(messages.map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(nextExpectedSeq).toBe(4);
    expect(buffer.size()).toBe(0);
  });

  it("stops drain at first gap", () => {
    const buffer = new OrderBuffer();
    buffer.add(token("a", { seq: 1 }));
    buffer.add(token("c", { seq: 3 }));

    const first = buffer.drainFrom(1);
    expect(first.messages.map((m) => m.seq)).toEqual([1]);
    expect(first.nextExpectedSeq).toBe(2);
    expect(buffer.size()).toBe(1);
    expect(buffer.bufferedSeqs()).toEqual([3]);

    buffer.add(token("b", { seq: 2 }));
    const second = buffer.drainFrom(2);
    expect(second.messages.map((m) => m.seq)).toEqual([2, 3]);
    expect(second.nextExpectedSeq).toBe(4);
    expect(buffer.size()).toBe(0);
  });

  it("returns empty drain when next expected is missing", () => {
    const buffer = new OrderBuffer();
    buffer.add(token("b", { seq: 2 }));

    const { messages, nextExpectedSeq } = buffer.drainFrom(1);
    expect(messages).toEqual([]);
    expect(nextExpectedSeq).toBe(1);
    expect(buffer.size()).toBe(1);
  });

  it("handles fully reversed delivery order", () => {
    const buffer = new OrderBuffer();
    for (const seq of [5, 4, 3, 2, 1]) {
      buffer.add(token(`t${seq}`, { seq }));
    }

    const { messages } = buffer.drainFrom(1);
    expect(messages.map((m) => m.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it("clear removes all buffered messages", () => {
    const buffer = new OrderBuffer();
    buffer.add(token("a", { seq: 1 }));
    buffer.add(token("b", { seq: 2 }));
    buffer.clear();
    expect(buffer.size()).toBe(0);
    expect(buffer.drainFrom(1).messages).toEqual([]);
  });
});
