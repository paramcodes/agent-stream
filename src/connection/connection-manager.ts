import type { ServerMessage } from "../protocol/types.js";
import type { SessionCoordinator } from "../session/session-coordinator.js";
import { connectionStore } from "../stores/connection-store.js";
import { getNextRetryAt } from "./backoff.js";
import type {
  ClientMessage,
  ConnectionManagerOptions,
  SentMessageRecord,
  WebSocketEvent,
  WebSocketFactory,
  WebSocketLike,
} from "./types.js";
import { WS_READY_STATE } from "./types.js";
import { createBrowserWebSocketFactory, safeSend } from "./websocket-transport.js";

const DEFAULT_TOOL_ACK_DELAY_MS = 50;
const DEFAULT_REPLAY_IDLE_MS = 75;

/**
 * Resilient WebSocket client: backoff, heartbeat, RESUME/replay, ProtocolEngine integration.
 */
export class ConnectionManager {
  private readonly coordinator: SessionCoordinator;
  private readonly wsFactory: WebSocketFactory;
  private readonly toolAckDelayMs: number;
  private readonly replayIdleMs: number;
  private readonly now: () => number;

  private socket: WebSocketLike | null = null;
  private socketGeneration = 0;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private replayIdleTimer: ReturnType<typeof setTimeout> | null = null;
  private toolAckTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalClose = false;
  private hadEstablishedSession = false;
  private isResuming = false;
  private readonly outboundLog: SentMessageRecord[] = [];

  private readonly boundHandlers = {
    onOpen: (gen: number) => (_event: WebSocketEvent) => this.handleOpen(gen),
    onMessage: (gen: number) => (event: WebSocketEvent) => {
      if (event.type === "message") {
        this.handleMessage(gen, event.data);
      }
    },
    onClose: (gen: number) => (event: WebSocketEvent) => {
      if (event.type === "close") {
        this.handleClose(gen, event.code, event.reason);
      }
    },
    onError: (gen: number) => (_event: WebSocketEvent) => this.handleError(gen),
  };

  private readonly socketListeners = new Map<
    number,
    {
      open: (event: WebSocketEvent) => void;
      message: (event: WebSocketEvent) => void;
      close: (event: WebSocketEvent) => void;
      error: (event: WebSocketEvent) => void;
    }
  >();

  constructor(coordinator: SessionCoordinator, options: ConnectionManagerOptions = {}) {
    this.coordinator = coordinator;
    this.wsFactory = options.wsFactory ?? createBrowserWebSocketFactory();
    this.toolAckDelayMs = options.toolAckDelayMs ?? DEFAULT_TOOL_ACK_DELAY_MS;
    this.replayIdleMs = options.replayIdleMs ?? DEFAULT_REPLAY_IDLE_MS;
    this.now = options.now ?? (() => Date.now());

    if (options.url) {
      connectionStore.getState().setUrl(options.url);
    }
  }

  connect(): void {
    this.intentionalClose = false;
    this.clearReconnectTimer();
    this.openSocket();
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.clearReconnectTimer();
    this.clearReplayIdleTimer();
    this.clearToolAckTimer();
    this.teardownSocket();
    connectionStore.getState().setPhase("disconnected");
    connectionStore.getState().setAttempt(0);
    connectionStore.getState().setNextRetryAt(null);
  }

  sendUserMessage(content: string, messageId: string): boolean {
    this.coordinator.submitUserMessage(content, messageId);
    return this.sendClientMessage({ type: "USER_MESSAGE", content });
  }

  getOutboundLog(): readonly SentMessageRecord[] {
    return this.outboundLog;
  }

  getSocketGeneration(): number {
    return this.socketGeneration;
  }

  isResumeInProgress(): boolean {
    return this.isResuming;
  }

  private openSocket(): void {
    this.teardownSocket();

    const url = connectionStore.getState().url;
    const generation = ++this.socketGeneration;
    const ws = this.wsFactory(url);

    this.socket = ws;
    connectionStore.getState().setPhase(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");

    const openHandler = this.boundHandlers.onOpen(generation);
    const messageHandler = this.boundHandlers.onMessage(generation);
    const closeHandler = this.boundHandlers.onClose(generation);
    const errorHandler = this.boundHandlers.onError(generation);

    this.socketListeners.set(generation, {
      open: openHandler,
      message: messageHandler,
      close: closeHandler,
      error: errorHandler,
    });

    ws.addEventListener("open", openHandler);
    ws.addEventListener("message", messageHandler);
    ws.addEventListener("close", closeHandler);
    ws.addEventListener("error", errorHandler);
  }

  private handleOpen(generation: number): void {
    if (!this.isCurrentSocket(generation)) {
      return;
    }

    this.reconnectAttempt = 0;
    connectionStore.getState().setAttempt(0);
    connectionStore.getState().setNextRetryAt(null);
    connectionStore.getState().setLastError(null);

    const resumeSeq = this.coordinator.getResumeLastSeq();
    if (this.hadEstablishedSession && resumeSeq > 0) {
      this.isResuming = true;
      this.coordinator.beginReplay();
      this.sendClientMessage({ type: "RESUME", last_seq: resumeSeq });
      this.scheduleReplayCompletionCheck();
      return;
    }

    this.isResuming = false;
    connectionStore.getState().markConnected();
    this.hadEstablishedSession = true;
  }

  private handleMessage(generation: number, raw: string): void {
    if (!this.isCurrentSocket(generation)) {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      connectionStore.getState().setLastError("malformed_json_frame");
      return;
    }

    const result = this.coordinator.ingest(parsed);
    this.handleProcessedEvents(result.processed);
    this.scheduleToolAcks();

    if (this.isResuming) {
      this.scheduleReplayCompletionCheck();
    } else if (result.processed.length > 0) {
      this.hadEstablishedSession = true;
    }
  }

  private handleProcessedEvents(events: readonly ServerMessage[]): void {
    for (const event of events) {
      if (event.type === "PING") {
        this.handlePing(event.challenge, event.seq);
      }
    }
  }

  private handlePing(challenge: string, seq: number): void {
    if (challenge.length === 0) {
      return;
    }
    this.sendClientMessage({ type: "PONG", echo: challenge });
    this.coordinator.recordPong(seq, challenge);
  }

  private handleClose(generation: number, code: number, reason: string): void {
    if (!this.isCurrentSocket(generation)) {
      return;
    }

    this.detachSocketListeners(generation);
    if (this.socketGeneration === generation) {
      this.socket = null;
    }

    this.clearReplayIdleTimer();
    this.clearToolAckTimer();

    if (this.intentionalClose) {
      connectionStore.getState().setPhase("disconnected");
      return;
    }

    if (this.isResuming) {
      this.coordinator.getEngine().endReplay();
      this.isResuming = false;
    }

    connectionStore.getState().setLastError(`closed:${code}:${reason || "unknown"}`);
    this.scheduleReconnect();
  }

  private handleError(generation: number): void {
    if (!this.isCurrentSocket(generation)) {
      return;
    }
    connectionStore.getState().setLastError("websocket_error");
  }

  private scheduleReconnect(): void {
    if (this.intentionalClose) {
      return;
    }

    const attempt = this.reconnectAttempt;
    const delay = getNextRetryAt(this.now(), attempt) - this.now();

    connectionStore.getState().setPhase("reconnecting");
    connectionStore.getState().setAttempt(attempt + 1);
    connectionStore.getState().setNextRetryAt(this.now() + delay);

    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.intentionalClose) {
        return;
      }
      this.reconnectAttempt += 1;
      this.openSocket();
    }, delay);
  }

  private scheduleReplayCompletionCheck(): void {
    this.clearReplayIdleTimer();
    this.replayIdleTimer = setTimeout(() => {
      this.replayIdleTimer = null;
      if (!this.isResuming) {
        return;
      }

      const engineState = this.coordinator.getEngine().getState();
      if (engineState.bufferedCount > 0) {
        this.scheduleReplayCompletionCheck();
        return;
      }

      this.coordinator.endReplay();
      this.isResuming = false;
      this.hadEstablishedSession = true;
    }, this.replayIdleMs);
  }

  private scheduleToolAcks(): void {
    this.clearToolAckTimer();
    const pending = this.coordinator.getToolCallsNeedingAck();
    if (pending.length === 0) {
      return;
    }

    this.toolAckTimer = setTimeout(() => {
      this.toolAckTimer = null;
      for (const callId of this.coordinator.getToolCallsNeedingAck()) {
        this.coordinator.acknowledgeToolRender(callId);
        this.sendClientMessage({ type: "TOOL_ACK", call_id: callId });
      }
    }, this.toolAckDelayMs);
  }

  private sendClientMessage(payload: ClientMessage): boolean {
    const sent = safeSend(this.socket, JSON.stringify(payload));
    if (sent) {
      this.outboundLog.push({ at: this.now(), payload });
    }
    return sent;
  }

  private isCurrentSocket(generation: number): boolean {
    return generation === this.socketGeneration && !this.intentionalClose;
  }

  private teardownSocket(): void {
    const generation = this.socketGeneration;
    this.detachSocketListeners(generation);
    if (this.socket && this.socket.readyState !== WS_READY_STATE.CLOSED) {
      try {
        this.socket.close(1000, "client_replace");
      } catch {
        // ignore close errors on stale sockets
      }
    }
    this.socket = null;
  }

  private detachSocketListeners(generation: number): void {
    const handlers = this.socketListeners.get(generation);
    const ws = this.socket;
    if (!handlers || !ws) {
      this.socketListeners.delete(generation);
      return;
    }
    ws.removeEventListener("open", handlers.open);
    ws.removeEventListener("message", handlers.message);
    ws.removeEventListener("close", handlers.close);
    ws.removeEventListener("error", handlers.error);
    this.socketListeners.delete(generation);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearReplayIdleTimer(): void {
    if (this.replayIdleTimer) {
      clearTimeout(this.replayIdleTimer);
      this.replayIdleTimer = null;
    }
  }

  private clearToolAckTimer(): void {
    if (this.toolAckTimer) {
      clearTimeout(this.toolAckTimer);
      this.toolAckTimer = null;
    }
  }
}
