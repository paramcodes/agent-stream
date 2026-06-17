import { describe, expect, it } from "vitest";
import { getBackoffDelayMs, getNextRetryAt, BACKOFF_SCHEDULE_MS } from "../backoff.js";

describe("backoff", () => {
  it("follows the assignment schedule", () => {
    expect(getBackoffDelayMs(0)).toBe(500);
    expect(getBackoffDelayMs(1)).toBe(1_000);
    expect(getBackoffDelayMs(2)).toBe(2_000);
    expect(getBackoffDelayMs(3)).toBe(4_000);
    expect(getBackoffDelayMs(4)).toBe(8_000);
    expect(getBackoffDelayMs(5)).toBe(10_000);
    expect(getBackoffDelayMs(99)).toBe(10_000);
  });

  it("computes next retry timestamp", () => {
    expect(getNextRetryAt(1_000, 0)).toBe(1_500);
    expect(getNextRetryAt(1_000, 3)).toBe(5_000);
  });

  it("caps at the final schedule entry", () => {
    expect(BACKOFF_SCHEDULE_MS[BACKOFF_SCHEDULE_MS.length - 1]).toBe(10_000);
  });
});
