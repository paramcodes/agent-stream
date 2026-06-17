import { contextStore } from "../stores/context-store.js";
import {
  selectActiveContextHistory,
  selectActiveContextId,
  selectComputedDiff,
  selectCurrentSnapshotMeta,
  selectCurrentSnapshotRef,
  selectContextScrubIndex,
  selectIsDiffLoading,
  selectSnapshotCount,
} from "../stores/selectors/context-selectors.js";
import { useStoreSlice } from "./use-store-slice.js";

export function useActiveContextId() {
  return useStoreSlice(contextStore, selectActiveContextId);
}

export function useActiveContextHistory() {
  return useStoreSlice(contextStore, selectActiveContextHistory);
}

export function useCurrentSnapshotMeta() {
  return useStoreSlice(contextStore, selectCurrentSnapshotMeta);
}

export function useCurrentSnapshotRef() {
  return useStoreSlice(contextStore, selectCurrentSnapshotRef);
}

export function useContextScrubIndex() {
  return useStoreSlice(contextStore, selectContextScrubIndex);
}

export function useContextDiff() {
  return useStoreSlice(contextStore, selectComputedDiff);
}

export function useIsContextDiffLoading() {
  return useStoreSlice(contextStore, selectIsDiffLoading);
}

export function useSnapshotCount() {
  return useStoreSlice(contextStore, selectSnapshotCount);
}

export function useContextStore() {
  return useStoreSlice(contextStore, (s) => s);
}
