import type { ProtocolStore } from "../protocol-store.js";

export const selectHighestProcessedSeq = (s: ProtocolStore) => s.highestProcessedSeq;
export const selectHighestReceivedSeq = (s: ProtocolStore) => s.highestReceivedSeq;
export const selectNextExpectedSeq = (s: ProtocolStore) => s.nextExpectedSeq;
export const selectBufferedCount = (s: ProtocolStore) => s.bufferedCount;
export const selectBufferedSeqs = (s: ProtocolStore) => s.bufferedSeqs;
export const selectIsReplaying = (s: ProtocolStore) => s.isReplaying;
export const selectIsProtocolPaused = (s: ProtocolStore) => s.isPaused;
export const selectDuplicateCount = (s: ProtocolStore) => s.duplicateCount;
export const selectResumeSeq = (s: ProtocolStore) => s.highestProcessedSeq;

export const selectProtocolDiagnostics = (s: ProtocolStore) => ({
  highestProcessedSeq: s.highestProcessedSeq,
  highestReceivedSeq: s.highestReceivedSeq,
  nextExpectedSeq: s.nextExpectedSeq,
  bufferedCount: s.bufferedCount,
  isReplaying: s.isReplaying,
  duplicateCount: s.duplicateCount,
});
