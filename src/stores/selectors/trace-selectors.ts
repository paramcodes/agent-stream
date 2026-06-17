import type { TraceStore } from "../trace-store.js";
import type { TraceEntry, TraceEntryKind } from "../../domain/trace/types.js";

function matchesFilter(entry: TraceEntry, types: readonly TraceEntryKind[], search: string): boolean {
  if (types.length > 0 && !types.includes(entry.kind)) {
    return false;
  }
  if (!search) {
    return true;
  }
  const needle = search.toLowerCase();
  const haystack = JSON.stringify(entry).toLowerCase();
  return haystack.includes(needle);
}

export const selectTraceEntries = (s: TraceStore) => s.entries;
export const selectTraceHighlightSeq = (s: TraceStore) => s.highlightSeq;
export const selectTraceFilters = (s: TraceStore) => s.filters;
export const selectTraceEntryCount = (s: TraceStore) => s.entries.length;

export const selectFilteredTraceEntries = (s: TraceStore): readonly TraceEntry[] => {
  const { types, search } = s.filters;
  if (types.length === 0 && !search) {
    return s.entries;
  }
  return s.entries.filter((e) => matchesFilter(e, types, search));
};

export const selectTraceEntryBySeq =
  (seq: number) =>
  (s: TraceStore): TraceEntry | null =>
    s.entries.find((e) => "seq" in e && e.seq === seq) ?? null;

export const selectToolCallPair =
  (callId: string) =>
  (s: TraceStore): { call: TraceEntry | null; result: TraceEntry | null } => {
    const call = s.entries.find((e) => e.kind === "tool_call" && e.callId === callId) ?? null;
    const result = s.entries.find((e) => e.kind === "tool_result" && e.callId === callId) ?? null;
    return { call, result };
  };

export const selectTokenBatchCount = (s: TraceStore) =>
  s.entries.filter((e) => e.kind === "token_batch").length;
