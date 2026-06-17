import {
  createUserMessage,
  markToolAcknowledged,
  reduceChatState,
  resetChatState,
  setChatHighlight,
} from "../domain/chat/chat-state-builder.js";
import {
  applyContextDiff,
  reduceContextState,
  resetContextState,
  setActiveContextId,
  setContextScrubIndex,
} from "../domain/context/context-reducer.js";
import { diffObjects } from "../domain/context/json-diff.js";
import { SnapshotStore } from "../domain/context/snapshot-store.js";
import type { ContextState } from "../domain/context/types.js";
import type { ChatState } from "../domain/chat/types.js";
import type { TraceState } from "../domain/trace/types.js";
import { TraceReducer, recordPong, setTraceFilters, setTraceHighlight } from "../domain/trace/trace-reducer.js";
import { ProtocolEngine } from "../protocol/protocol-engine.js";
import type { ReceiveResult, ServerMessage } from "../protocol/types.js";
import { chatStore } from "../stores/chat-store.js";
import { connectionStore } from "../stores/connection-store.js";
import { contextStore } from "../stores/context-store.js";
import { protocolStore } from "../stores/protocol-store.js";
import { traceStore } from "../stores/trace-store.js";

export interface SessionCoordinatorOptions {
  readonly wsUrl?: string;
  readonly onToolAckRequired?: (callId: string) => void;
}

/**
 * Orchestrates ProtocolEngine → domain reducers → Zustand stores.
 * All protocol logic lives here — never in React components.
 */
export class SessionCoordinator {
  private readonly engine: ProtocolEngine;
  private readonly traceReducer = new TraceReducer();
  private readonly snapshotStore = new SnapshotStore();

  private chatState: ChatState = resetChatState();
  private traceState: TraceState = this.traceReducer.reset();
  private contextState: ContextState = resetContextState();
  private ackedToolCalls = new Set<string>();

  constructor(options: SessionCoordinatorOptions = {}) {
    if (options.wsUrl) {
      connectionStore.getState().setUrl(options.wsUrl);
    }

    this.engine = new ProtocolEngine({
      onEvent: (event) => this.dispatchEvent(event),
    });
  }

  getEngine(): ProtocolEngine {
    return this.engine;
  }

  getSnapshotStore(): SnapshotStore {
    return this.snapshotStore;
  }

  /** Ingest a raw WebSocket frame. */
  ingest(raw: unknown): ReceiveResult {
    const result = this.engine.receive(raw);
    protocolStore.getState().recordReceive(result.action);
    protocolStore.getState().syncFromEngine(this.engine.getState());
    return result;
  }

  /** Begin reconnect replay burst. */
  beginReplay(): void {
    this.engine.beginReplay();
    connectionStore.getState().setPhase("resuming");
    protocolStore.getState().syncFromEngine(this.engine.getState());
  }

  /** End reconnect replay burst. */
  endReplay(): void {
    this.engine.flush();
    this.traceState = this.traceReducer.flush(this.traceState);
    this.syncTraceStore();
    this.engine.endReplay();
    connectionStore.getState().markConnected();
    protocolStore.getState().syncFromEngine(this.engine.getState());
  }

  getResumeLastSeq(): number {
    return this.engine.getResumeLastSeq();
  }

  /** Queue a user message in chat state (protocol send is ConnectionManager's job). */
  submitUserMessage(content: string, id: string): void {
    this.engine.reset();
    this.traceReducer.reset();
    this.snapshotStore.clear();
    this.ackedToolCalls.clear();

    protocolStore.getState().reset();
    contextStore.getState().reset();

    this.chatState = createUserMessage(content, id);
    this.traceState = this.traceReducer.reset();
    this.contextState = resetContextState();

    this.syncChatStore();
    this.syncTraceStore();
    this.syncContextStore();
    protocolStore.getState().syncFromEngine(this.engine.getState());
  }

  recordPong(seq: number, challenge: string): void {
    this.traceState = recordPong(this.traceState, seq, challenge);
    this.syncTraceStore();
  }

  setConnectionPhase(phase: import("../stores/types.js").ConnectionPhase): void {
    connectionStore.getState().setPhase(phase);
  }

  /** Call after a tool card is rendered — transitions pending_ack → waiting_result. */
  acknowledgeToolRender(callId: string): void {
    if (this.ackedToolCalls.has(callId)) {
      return;
    }
    this.ackedToolCalls.add(callId);
    this.chatState = markToolAcknowledged(this.chatState, callId);
    this.syncChatStore();
  }

  getToolCallsNeedingAck(): readonly string[] {
    const pending: string[] = [];
    for (const msg of this.chatState.messages) {
      if (msg.role !== "agent") {
        continue;
      }
      for (const seg of msg.segments) {
        if (seg.kind === "tool_call" && seg.status === "pending_ack") {
          pending.push(seg.callId);
        }
      }
    }
    return pending;
  }

  setTraceFilters(filters: Partial<TraceState["filters"]>): void {
    this.traceState = setTraceFilters(this.traceState, filters);
    this.syncTraceStore();
  }

  setHighlightSeq(seq: number | null): void {
    this.chatState = setChatHighlight(this.chatState, seq);
    this.traceState = setTraceHighlight(this.traceState, seq);
    this.syncChatStore();
    this.syncTraceStore();
  }

  setContextScrubIndex(contextId: string, index: number): void {
    this.contextState = setContextScrubIndex(this.contextState, contextId, index);
    this.syncContextStore();
    this.scheduleDiffComputation(contextId);
  }

  setActiveContextId(contextId: string | null): void {
    this.contextState = setActiveContextId(this.contextState, contextId);
    this.syncContextStore();
  }

  /** Read snapshot data by ref without putting payload in Zustand. */
  getSnapshotData(ref: string): Record<string, unknown> | null {
    return this.snapshotStore.get(ref)?.data ?? null;
  }

  reset(): void {
    this.engine.reset();
    this.traceReducer.reset();
    this.snapshotStore.clear();
    this.ackedToolCalls.clear();
    this.chatState = resetChatState();
    this.traceState = this.traceReducer.reset();
    this.contextState = resetContextState();

    chatStore.getState().reset();
    traceStore.getState().reset();
    contextStore.getState().reset();
    protocolStore.getState().reset();
  }

  private dispatchEvent(event: ServerMessage): void {
    this.chatState = reduceChatState(this.chatState, event);
    this.syncChatStore();

    this.traceState = this.traceReducer.reduce(this.traceState, event, {
      snapshotByteSize: (ref) => this.snapshotStore.getByteSize(ref),
    });
    this.syncTraceStore();

    if (event.type === "CONTEXT_SNAPSHOT") {
      this.contextState = reduceContextState(this.contextState, event, this.snapshotStore);
      this.syncContextStore();
      this.scheduleDiffComputation(event.context_id);
    }

    protocolStore.getState().syncFromEngine(this.engine.getState());
  }

  private scheduleDiffComputation(contextId: string): void {
    const history = this.contextState.histories[contextId];
    if (!history || history.snapshots.length === 0) {
      return;
    }

    const run = (): void => {
      const current = history.snapshots[history.currentIndex];
      const previous =
        history.currentIndex > 0 ? history.snapshots[history.currentIndex - 1] : null;

      if (!current) {
        this.contextState = applyContextDiff(this.contextState, null);
        this.syncContextStore();
        return;
      }

      const after = this.snapshotStore.get(current.dataRef)?.data ?? {};
      const before = previous
        ? (this.snapshotStore.get(previous.dataRef)?.data ?? null)
        : null;

      const diff = diffObjects(before, after);
      this.contextState = applyContextDiff(this.contextState, diff);
      this.syncContextStore();
    };

    const meta = history.snapshots[history.currentIndex];
    if (meta && meta.byteSize > 100_000 && typeof globalThis.requestIdleCallback === "function") {
      globalThis.requestIdleCallback(() => run());
    } else {
      run();
    }
  }

  private syncChatStore(): void {
    chatStore.getState().replace(this.chatState);
  }

  private syncTraceStore(): void {
    traceStore.getState().replace(this.traceState);
  }

  private syncContextStore(): void {
    contextStore.getState().replace(this.contextState);
  }
}
