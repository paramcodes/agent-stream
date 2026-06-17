import { createStore } from "zustand/vanilla";
import type { ReceiveAction } from "../protocol/types.js";
import type { ProtocolEngineState } from "../protocol/types.js";

export interface ProtocolStoreState extends ProtocolEngineState {
  readonly lastReceiveAction: ReceiveAction | null;
  readonly duplicateCount: number;
  readonly invalidCount: number;
}

export interface ProtocolActions {
  syncFromEngine: (engineState: ProtocolEngineState) => void;
  recordReceive: (action: ReceiveAction) => void;
  reset: () => void;
}

export type ProtocolStore = ProtocolStoreState & ProtocolActions;

const INITIAL_PROTOCOL_STATE: ProtocolStoreState = {
  highestReceivedSeq: 0,
  highestProcessedSeq: 0,
  nextExpectedSeq: 1,
  bufferedSeqs: [],
  bufferedCount: 0,
  processedCount: 0,
  isReplaying: false,
  isPaused: false,
  lastReceiveAction: null,
  duplicateCount: 0,
  invalidCount: 0,
};

export const protocolStore = createStore<ProtocolStore>((set) => ({
  ...INITIAL_PROTOCOL_STATE,

  syncFromEngine: (engineState) =>
    set((s) => ({
      ...s,
      ...engineState,
      bufferedSeqs: [...engineState.bufferedSeqs],
    })),

  recordReceive: (action) =>
    set((s) => ({
      ...s,
      lastReceiveAction: action,
      duplicateCount: action === "duplicate" ? s.duplicateCount + 1 : s.duplicateCount,
      invalidCount: action === "invalid" ? s.invalidCount + 1 : s.invalidCount,
    })),

  reset: () => set({ ...INITIAL_PROTOCOL_STATE }),
}));
