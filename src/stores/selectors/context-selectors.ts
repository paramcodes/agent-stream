import type { ContextStore } from "../context-store.js";
import type { ContextHistory, ContextSnapshotMeta } from "../../domain/context/types.js";

export const selectActiveContextId = (s: ContextStore) => s.activeContextId;
export const selectContextHistories = (s: ContextStore) => s.histories;
export const selectComputedDiff = (s: ContextStore) => s.computedDiff;
export const selectIsDiffLoading = (s: ContextStore) => s.isDiffLoading;

export const selectActiveContextHistory = (s: ContextStore): ContextHistory | null => {
  if (!s.activeContextId) {
    return null;
  }
  return s.histories[s.activeContextId] ?? null;
};

export const selectContextHistoryById =
  (contextId: string) =>
  (s: ContextStore): ContextHistory | null =>
    s.histories[contextId] ?? null;

export const selectCurrentSnapshotMeta = (s: ContextStore): ContextSnapshotMeta | null => {
  const history = selectActiveContextHistory(s);
  if (!history || history.snapshots.length === 0) {
    return null;
  }
  return history.snapshots[history.currentIndex] ?? null;
};

export const selectCurrentSnapshotRef = (s: ContextStore): string | null => {
  const meta = selectCurrentSnapshotMeta(s);
  return meta?.dataRef ?? null;
};

export const selectSnapshotCount = (s: ContextStore): number => {
  const history = selectActiveContextHistory(s);
  return history?.snapshots.length ?? 0;
};

export const selectContextScrubIndex = (s: ContextStore): number => {
  const history = selectActiveContextHistory(s);
  return history?.currentIndex ?? 0;
};
