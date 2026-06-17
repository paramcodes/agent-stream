import { describe, expect, it } from "vitest";
import { ProcessedSeqTracker } from "../processed-seq-tracker.js";

describe("ProcessedSeqTracker", () => {
  it("starts with zero processed seq", () => {
    const tracker = new ProcessedSeqTracker();
    expect(tracker.getHighestProcessedSeq()).toBe(0);
    expect(tracker.getNextExpectedSeq()).toBe(1);
    expect(tracker.isProcessed(1)).toBe(false);
  });

  it("marks seq as processed and advances cursor", () => {
    const tracker = new ProcessedSeqTracker();
    tracker.markProcessed(1);
    expect(tracker.getHighestProcessedSeq()).toBe(1);
    expect(tracker.getNextExpectedSeq()).toBe(2);
    expect(tracker.isProcessed(1)).toBe(true);
  });

  it("treats lower seq as processed after advancing", () => {
    const tracker = new ProcessedSeqTracker();
    tracker.markProcessed(1);
    tracker.markProcessed(2);
    tracker.markProcessed(3);
    expect(tracker.isProcessed(2)).toBe(true);
    expect(tracker.isProcessed(3)).toBe(true);
    expect(tracker.isProcessed(4)).toBe(false);
  });

  it("ignores markProcessed for already-covered seq", () => {
    const tracker = new ProcessedSeqTracker();
    tracker.markProcessed(1);
    tracker.markProcessed(2);
    tracker.markProcessed(2);
    expect(tracker.getHighestProcessedSeq()).toBe(2);
    expect(tracker.getProcessedCount()).toBe(2);
  });

  it("resets to initial cursor", () => {
    const tracker = new ProcessedSeqTracker();
    tracker.markProcessed(1);
    tracker.markProcessed(2);
    tracker.reset(0);
    expect(tracker.getHighestProcessedSeq()).toBe(0);
    expect(tracker.getNextExpectedSeq()).toBe(1);
    expect(tracker.isProcessed(1)).toBe(false);
    expect(tracker.getProcessedCount()).toBe(0);
  });
});
