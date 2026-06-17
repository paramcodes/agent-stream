import { traceStore } from "../stores/trace-store.js";
import {
  selectFilteredTraceEntries,
  selectTraceEntries,
  selectTraceEntryCount,
  selectTraceFilters,
  selectTraceHighlightSeq,
  selectTokenBatchCount,
  selectTraceEntryBySeq,
} from "../stores/selectors/trace-selectors.js";
import { useStoreSlice } from "./use-store-slice.js";

export function useTraceEntries() {
  return useStoreSlice(traceStore, selectTraceEntries);
}

export function useFilteredTraceEntries() {
  return useStoreSlice(traceStore, selectFilteredTraceEntries);
}

export function useTraceEntryCount() {
  return useStoreSlice(traceStore, selectTraceEntryCount);
}

export function useTraceFilters() {
  return useStoreSlice(traceStore, selectTraceFilters);
}

export function useTraceHighlightSeq() {
  return useStoreSlice(traceStore, selectTraceHighlightSeq);
}

export function useTokenBatchCount() {
  return useStoreSlice(traceStore, selectTokenBatchCount);
}

export function useTraceEntryBySeq(seq: number) {
  return useStoreSlice(traceStore, selectTraceEntryBySeq(seq));
}

export function useTraceStore() {
  return useStoreSlice(traceStore, (s) => s);
}
