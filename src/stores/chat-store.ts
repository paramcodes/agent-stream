import { createStore } from "zustand/vanilla";
import type { ChatState } from "../domain/chat/types.js";
import { INITIAL_CHAT_STATE } from "../domain/chat/types.js";

export interface ChatActions {
  replace: (state: ChatState) => void;
  reset: () => void;
}

export type ChatStore = ChatState & ChatActions;

export const chatStore = createStore<ChatStore>((set) => ({
  ...INITIAL_CHAT_STATE,

  replace: (state) =>
    set((current) =>
      current === state
        ? current
        : {
            ...state,
            messages: [...state.messages],
          },
    ),

  reset: () => set({ ...INITIAL_CHAT_STATE }),
}));
