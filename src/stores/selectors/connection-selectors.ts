import type { ConnectionStore } from "../connection-store.js";

export const selectConnectionPhase = (s: ConnectionStore) => s.phase;
export const selectConnectionAttempt = (s: ConnectionStore) => s.attempt;
export const selectConnectionUrl = (s: ConnectionStore) => s.url;
export const selectConnectionError = (s: ConnectionStore) => s.lastError;
export const selectNextRetryAt = (s: ConnectionStore) => s.nextRetryAt;
export const selectIsConnected = (s: ConnectionStore) => s.phase === "connected";
export const selectIsReconnecting = (s: ConnectionStore) =>
  s.phase === "reconnecting" || s.phase === "resuming";
export const selectShowConnectionIndicator = (s: ConnectionStore) =>
  s.phase === "reconnecting" || s.phase === "resuming" || s.phase === "connecting";

export const selectConnectionSummary = (s: ConnectionStore) => ({
  phase: s.phase,
  attempt: s.attempt,
  lastError: s.lastError,
});
