import type {
  WebSocketCloseEvent,
  WebSocketErrorEvent,
  WebSocketLike,
  WebSocketMessageEvent,
  WebSocketOpenEvent,
} from "../types.js";
import { WS_READY_STATE } from "../types.js";

type Listener = (
  event: WebSocketOpenEvent | WebSocketMessageEvent | WebSocketCloseEvent | WebSocketErrorEvent,
) => void;

/**
 * In-memory WebSocket for unit tests.
 */
export class MockWebSocket implements WebSocketLike {
  private _readyState: number;
  readonly sent: string[] = [];

  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(initialState: number = WS_READY_STATE.CONNECTING) {
    this._readyState = initialState;
  }

  get readyState(): number {
    return this._readyState;
  }

  send(data: string): void {
    if (this._readyState !== WS_READY_STATE.OPEN) {
      throw new Error("WebSocket is not open");
    }
    this.sent.push(data);
  }

  close(code = 1000, reason = ""): void {
    this._readyState = WS_READY_STATE.CLOSED;
    this.emit({
      type: "close",
      code,
      reason,
      wasClean: code === 1000,
    });
  }

  addEventListener(type: "open" | "message" | "close" | "error", listener: Listener): void {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: "open" | "message" | "close" | "error", listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  simulateOpen(): void {
    this._readyState = WS_READY_STATE.OPEN;
    this.emit({ type: "open" });
  }

  simulateMessage(data: string | Record<string, unknown> | object): void {
    const payload = typeof data === "string" ? data : JSON.stringify(data);
    this.emit({ type: "message", data: payload });
  }

  simulateClose(code = 1006, reason = "", wasClean = false): void {
    this._readyState = WS_READY_STATE.CLOSED;
    this.emit({ type: "close", code, reason, wasClean });
  }

  simulateError(message = "error"): void {
    this.emit({ type: "error", message });
  }

  private emit(
    event: WebSocketOpenEvent | WebSocketMessageEvent | WebSocketCloseEvent | WebSocketErrorEvent,
  ): void {
    const handlers = this.listeners.get(event.type);
    if (!handlers) {
      return;
    }
    for (const handler of handlers) {
      handler(event);
    }
  }
}
