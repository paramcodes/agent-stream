import type { ContextDiff } from "./json-diff.js";

export interface ContextSnapshotMeta {
  readonly contextId: string;
  readonly seq: number;
  readonly dataRef: string;
  readonly byteSize: number;
  readonly timestamp: number;
}

export interface ContextHistory {
  readonly contextId: string;
  readonly snapshots: readonly ContextSnapshotMeta[];
  readonly currentIndex: number;
}

export interface ContextState {
  readonly histories: Readonly<Record<string, ContextHistory>>;
  readonly activeContextId: string | null;
  readonly computedDiff: ContextDiff | null;
  readonly isDiffLoading: boolean;
}

export const INITIAL_CONTEXT_STATE: ContextState = {
  histories: {},
  activeContextId: null,
  computedDiff: null,
  isDiffLoading: false,
};
