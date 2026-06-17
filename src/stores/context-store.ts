import { createStore } from "zustand/vanilla";
import type { ContextState } from "../domain/context/types.js";
import { INITIAL_CONTEXT_STATE } from "../domain/context/types.js";

export interface ContextActions {
  replace: (state: ContextState) => void;
  reset: () => void;
}

export type ContextStore = ContextState & ContextActions;

export const contextStore = createStore<ContextStore>((set) => ({
  ...INITIAL_CONTEXT_STATE,

  replace: (state) =>
    set((current) =>
      current === state
        ? current
        : {
            ...state,
            histories: { ...state.histories },
          },
    ),

  reset: () => set({ ...INITIAL_CONTEXT_STATE }),
}));
