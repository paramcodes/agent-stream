export type ClientMessage =
  | { type: "USER_MESSAGE"; content: string }
  | { type: "PONG"; echo: string }
  | { type: "RESUME"; last_seq: number }
  | { type: "TOOL_ACK"; call_id: string };

export const WS_READY_STATE = {
  CONNECTING: 0,
  OPEN: 1,
  CLOSING: 2,
  CLOSED: 3,
} as const;

/**
 * Minimal WebSocket surface for testability and browser use.
 */
export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (event: WebSocketEvent) => void,
  ): void;
  removeEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (event: WebSocketEvent) => void,
  ): void;
}

export interface WebSocketOpenEvent {
  type: "open";
}

export interface WebSocketMessageEvent {
  type: "message";
  data: string;
}

export interface WebSocketCloseEvent {
  type: "close";
  code: number;
  reason: string;
  wasClean: boolean;
}

export interface WebSocketErrorEvent {
  type: "error";
  message?: string;
}

export type WebSocketEvent =
  | WebSocketOpenEvent
  | WebSocketMessageEvent
  | WebSocketCloseEvent
  | WebSocketErrorEvent;

export type WebSocketFactory = (url: string) => WebSocketLike;

export interface ConnectionManagerOptions {
  readonly url?: string;
  readonly wsFactory?: WebSocketFactory;
  readonly toolAckDelayMs?: number;
  readonly replayIdleMs?: number;
  readonly now?: () => number;
}

export interface SentMessageRecord {
  readonly at: number;
  readonly payload: ClientMessage;
}
