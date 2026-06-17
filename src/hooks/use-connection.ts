import { connectionStore } from "../stores/connection-store.js";
import {
  selectConnectionPhase,
  selectConnectionSummary,
  selectIsConnected,
  selectIsReconnecting,
  selectShowConnectionIndicator,
} from "../stores/selectors/connection-selectors.js";
import { useStoreSlice } from "./use-store-slice.js";

export function useConnectionPhase() {
  return useStoreSlice(connectionStore, selectConnectionPhase);
}

export function useIsConnected() {
  return useStoreSlice(connectionStore, selectIsConnected);
}

export function useIsReconnecting() {
  return useStoreSlice(connectionStore, selectIsReconnecting);
}

export function useShowConnectionIndicator() {
  return useStoreSlice(connectionStore, selectShowConnectionIndicator);
}

export function useConnectionSummary() {
  return useStoreSlice(connectionStore, selectConnectionSummary);
}

export function useConnectionStore() {
  return useStoreSlice(connectionStore, (s) => s);
}
