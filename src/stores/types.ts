export type ConnectionPhase =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "resuming";

export interface ConnectionState {
  readonly phase: ConnectionPhase;
  readonly attempt: number;
  readonly nextRetryAt: number | null;
  readonly lastError: string | null;
  readonly url: string;
  readonly connectedAt: number | null;
}

export const INITIAL_CONNECTION_STATE: ConnectionState = {
  phase: "disconnected",
  attempt: 0,
  nextRetryAt: null,
  lastError: null,
  url: "ws://localhost:4747/ws",
  connectedAt: null,
};
