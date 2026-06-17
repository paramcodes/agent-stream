import type { ServerMessage } from "../../protocol/types.js";
import type { SnapshotStore } from "./snapshot-store.js";
import type { ContextHistory, ContextSnapshotMeta, ContextState } from "./types.js";
import { INITIAL_CONTEXT_STATE } from "./types.js";

export function reduceContextState(
  state: ContextState,
  event: Extract<ServerMessage, { type: "CONTEXT_SNAPSHOT" }>,
  snapshotStore: SnapshotStore,
): ContextState {
  const dataRef = snapshotStore.put(event.context_id, event.seq, event.data);
  const byteSize = snapshotStore.getByteSize(dataRef);

  const meta: ContextSnapshotMeta = {
    contextId: event.context_id,
    seq: event.seq,
    dataRef,
    byteSize,
    timestamp: Date.now(),
  };

  const existing = state.histories[event.context_id];
  const history: ContextHistory = existing
    ? appendSnapshot(existing, meta)
    : {
        contextId: event.context_id,
        snapshots: [meta],
        currentIndex: 0,
      };

  return {
    ...state,
    histories: {
      ...state.histories,
      [event.context_id]: history,
    },
    activeContextId: event.context_id,
    computedDiff: null,
    isDiffLoading: byteSize > 100_000,
  };
}

function appendSnapshot(history: ContextHistory, meta: ContextSnapshotMeta): ContextHistory {
  if (history.snapshots.some((s) => s.seq === meta.seq)) {
    return history;
  }
  const snapshots = [...history.snapshots, meta].sort((a, b) => a.seq - b.seq);
  return {
    ...history,
    snapshots,
    currentIndex: snapshots.length - 1,
  };
}

export function setContextScrubIndex(
  state: ContextState,
  contextId: string,
  index: number,
): ContextState {
  const history = state.histories[contextId];
  if (!history) {
    return state;
  }
  const clamped = Math.max(0, Math.min(index, history.snapshots.length - 1));
  if (clamped === history.currentIndex) {
    return state;
  }
  return {
    ...state,
    histories: {
      ...state.histories,
      [contextId]: { ...history, currentIndex: clamped },
    },
    computedDiff: null,
    isDiffLoading: true,
  };
}

export function setActiveContextId(state: ContextState, contextId: string | null): ContextState {
  if (state.activeContextId === contextId) {
    return state;
  }
  return { ...state, activeContextId: contextId };
}

export function applyContextDiff(
  state: ContextState,
  diff: ContextState["computedDiff"],
): ContextState {
  return { ...state, computedDiff: diff, isDiffLoading: false };
}

export function resetContextState(): ContextState {
  return INITIAL_CONTEXT_STATE;
}
