import type { ConnectionStore } from "./connection-store.js";
import { connectionStore } from "./connection-store.js";
import type { ProtocolStore } from "./protocol-store.js";
import { protocolStore } from "./protocol-store.js";
import type { ChatStore } from "./chat-store.js";
import { chatStore } from "./chat-store.js";
import type { TraceStore } from "./trace-store.js";
import { traceStore } from "./trace-store.js";
import type { ContextStore } from "./context-store.js";
import { contextStore } from "./context-store.js";

export type { ConnectionPhase, ConnectionState } from "./types.js";
export { connectionStore, type ConnectionStore, type ConnectionActions } from "./connection-store.js";
export { protocolStore, type ProtocolStore, type ProtocolActions } from "./protocol-store.js";
export { chatStore, type ChatStore, type ChatActions } from "./chat-store.js";
export { traceStore, type TraceStore, type TraceActions } from "./trace-store.js";
export { contextStore, type ContextStore, type ContextActions } from "./context-store.js";

export interface AppStores {
  connection: typeof connectionStore;
  protocol: typeof protocolStore;
  chat: typeof chatStore;
  trace: typeof traceStore;
  context: typeof contextStore;
}

export const stores: AppStores = {
  connection: connectionStore,
  protocol: protocolStore,
  chat: chatStore,
  trace: traceStore,
  context: contextStore,
};

export function resetAllStores(): void {
  connectionStore.getState().reset();
  protocolStore.getState().reset();
  chatStore.getState().reset();
  traceStore.getState().reset();
  contextStore.getState().reset();
}

export type RootStoreSlice =
  | ConnectionStore
  | ProtocolStore
  | ChatStore
  | TraceStore
  | ContextStore;
