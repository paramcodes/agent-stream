import { describe, expect, it } from "vitest";
import { isServerMessage } from "../messages.js";
import { ping, token } from "./helpers.js";

describe("isServerMessage", () => {
  it("accepts valid server messages", () => {
    expect(isServerMessage(token("hi", { seq: 1 }))).toBe(true);
    expect(isServerMessage(ping({ seq: 2 }))).toBe(true);
  });

  it("rejects missing or invalid seq", () => {
    expect(isServerMessage({ type: "TOKEN", text: "x", stream_id: "s" })).toBe(false);
    expect(isServerMessage({ type: "TOKEN", seq: 0, text: "x", stream_id: "s" })).toBe(false);
    expect(isServerMessage({ type: "TOKEN", seq: 1.5, text: "x", stream_id: "s" })).toBe(false);
  });

  it("rejects unknown type", () => {
    expect(isServerMessage({ type: "UNKNOWN", seq: 1 })).toBe(false);
  });

  it("rejects non-objects", () => {
    expect(isServerMessage(null)).toBe(false);
    expect(isServerMessage("TOKEN")).toBe(false);
    expect(isServerMessage(undefined)).toBe(false);
  });
});
