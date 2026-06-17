import { createStore } from "zustand/vanilla";
import type { TraceState } from "../domain/trace/types.js";
import { INITIAL_TRACE_STATE } from "../domain/trace/types.js";

export interface TraceActions {
  replace: (state: TraceState) => void;
  reset: () => void;
}

export type TraceStore = TraceState & TraceActions;

export const traceStore = createStore<TraceStore>((set) => ({
  ...INITIAL_TRACE_STATE,

  replace: (state) =>
    set((current) =>
      current === state
        ? current
        : {
            ...state,
            entries: [...state.entries],
            filters: { ...state.filters, types: [...state.filters.types] },
          },
    ),

  reset: () => set({ ...INITIAL_TRACE_STATE }),
}));
