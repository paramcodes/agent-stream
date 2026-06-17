import { createStore } from "zustand/vanilla";
import type { ConnectionState } from "./types.js";
import { INITIAL_CONNECTION_STATE } from "./types.js";

export interface ConnectionActions {
  setPhase: (phase: ConnectionState["phase"]) => void;
  setAttempt: (attempt: number) => void;
  setNextRetryAt: (nextRetryAt: number | null) => void;
  setLastError: (lastError: string | null) => void;
  setUrl: (url: string) => void;
  markConnected: () => void;
  reset: () => void;
}

export type ConnectionStore = ConnectionState & ConnectionActions;

export const connectionStore = createStore<ConnectionStore>((set) => ({
  ...INITIAL_CONNECTION_STATE,

  setPhase: (phase) =>
    set((s) => (s.phase === phase ? s : { ...s, phase })),

  setAttempt: (attempt) =>
    set((s) => (s.attempt === attempt ? s : { ...s, attempt })),

  setNextRetryAt: (nextRetryAt) =>
    set((s) => (s.nextRetryAt === nextRetryAt ? s : { ...s, nextRetryAt })),

  setLastError: (lastError) =>
    set((s) => (s.lastError === lastError ? s : { ...s, lastError })),

  setUrl: (url) =>
    set((s) => (s.url === url ? s : { ...s, url })),

  markConnected: () =>
    set((s) => ({
      ...s,
      phase: "connected",
      attempt: 0,
      nextRetryAt: null,
      lastError: null,
      connectedAt: Date.now(),
    })),

  reset: () => set({ ...INITIAL_CONNECTION_STATE }),
}));
