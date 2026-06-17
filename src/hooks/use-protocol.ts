import { protocolStore } from "../stores/protocol-store.js";
import {
  selectHighestProcessedSeq,
  selectProtocolDiagnostics,
  selectResumeSeq,
  selectIsReplaying,
  selectBufferedCount,
} from "../stores/selectors/protocol-selectors.js";
import { useStoreSlice } from "./use-store-slice.js";

export function useHighestProcessedSeq() {
  return useStoreSlice(protocolStore, selectHighestProcessedSeq);
}

export function useResumeSeq() {
  return useStoreSlice(protocolStore, selectResumeSeq);
}

export function useIsReplaying() {
  return useStoreSlice(protocolStore, selectIsReplaying);
}

export function useBufferedCount() {
  return useStoreSlice(protocolStore, selectBufferedCount);
}

export function useProtocolDiagnostics() {
  return useStoreSlice(protocolStore, selectProtocolDiagnostics);
}

export function useProtocolStore() {
  return useStoreSlice(protocolStore, (s) => s);
}
