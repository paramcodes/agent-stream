import { isServerMessage } from "./messages.js";
import { OrderBuffer } from "./order-buffer.js";
import { ProcessedSeqTracker } from "./processed-seq-tracker.js";
import type {
  ProtocolEngineOptions,
  ProtocolEngineState,
  ReceiveResult,
  ServerMessage,
} from "./types.js";

/**
 * Core protocol processor: ordering, deduplication, replay, and resume support.
 *
 * Invariants:
 * - Events are delivered to {@link ProtocolEngineOptions.onEvent} in strict seq order.
 * - {@link getLastProcessedSeq} is the RESUME cursor (processed, not merely received).
 * - Duplicate and replayed events are never delivered twice.
 */
export class ProtocolEngine {
  private readonly onEvent: ProtocolEngineOptions["onEvent"];
  private readonly onDuplicate: ProtocolEngineOptions["onDuplicate"];
  private readonly orderBuffer = new OrderBuffer();
  private readonly processedTracker: ProcessedSeqTracker;
  private highestReceivedSeq = 0;
  private isReplaying = false;
  private isPaused = false;

  constructor(options: ProtocolEngineOptions) {
    this.onEvent = options.onEvent;
    this.onDuplicate = options.onDuplicate;
    const initialSeq = options.initialSeq ?? 1;
    this.processedTracker = new ProcessedSeqTracker(initialSeq - 1);
  }

  /**
   * Accept a server event. May buffer, deduplicate, or drain and process immediately.
   */
  receive(raw: unknown): ReceiveResult {
    if (this.isPaused) {
      return {
        action: "invalid",
        processed: [],
        reason: "engine is paused",
      };
    }

    if (!isServerMessage(raw)) {
      return {
        action: "invalid",
        processed: [],
        reason: "invalid server message",
      };
    }

    const event = raw;

    this.highestReceivedSeq = Math.max(this.highestReceivedSeq, event.seq);

    if (this.processedTracker.isProcessed(event.seq)) {
      this.onDuplicate?.(event);
      return { action: "duplicate", processed: [] };
    }

    if (!this.orderBuffer.add(event)) {
      this.onDuplicate?.(event);
      return { action: "duplicate", processed: [] };
    }

    const processed = this.drainAndProcess();

    if (processed.length > 0) {
      return { action: "processed", processed };
    }

    return { action: "buffered", processed: [] };
  }

  /** Highest seq safely incorporated into downstream state. Use for RESUME.last_seq. */
  getLastProcessedSeq(): number {
    return this.processedTracker.getHighestProcessedSeq();
  }

  /** Alias for resume payload construction. */
  getResumeLastSeq(): number {
    return this.getLastProcessedSeq();
  }

  getState(): ProtocolEngineState {
    return {
      highestReceivedSeq: this.highestReceivedSeq,
      highestProcessedSeq: this.processedTracker.getHighestProcessedSeq(),
      nextExpectedSeq: this.processedTracker.getNextExpectedSeq(),
      bufferedSeqs: this.orderBuffer.bufferedSeqs(),
      bufferedCount: this.orderBuffer.size(),
      processedCount: this.processedTracker.getProcessedCount(),
      isReplaying: this.isReplaying,
      isPaused: this.isPaused,
    };
  }

  /**
   * Mark the start of a reconnect replay burst. Diagnostics only — dedup still applies.
   */
  beginReplay(): void {
    this.isReplaying = true;
  }

  /**
   * Mark the end of a reconnect replay burst.
   */
  endReplay(): void {
    this.isReplaying = false;
  }

  /**
   * Pause ingestion (e.g. while swapping WebSocket instances).
   * Buffered and processed state is preserved.
   */
  pause(): void {
    this.isPaused = true;
  }

  resume(): void {
    this.isPaused = false;
  }

  /**
   * Reset for a new server conversation turn (USER_MESSAGE resets server seq).
   */
  reset(): void {
    this.highestReceivedSeq = 0;
    this.isReplaying = false;
    this.isPaused = false;
    this.orderBuffer.clear();
    this.processedTracker.reset(0);
  }

  /**
   * Attempt to drain any buffered events that have become contiguous.
   * Useful after replay completes without new arrivals.
   */
  flush(): readonly ServerMessage[] {
    return this.drainAndProcess();
  }

  private drainAndProcess(): ServerMessage[] {
    const emitted: ServerMessage[] = [];

    for (;;) {
      const { messages, nextExpectedSeq } = this.orderBuffer.drainFrom(
        this.processedTracker.getNextExpectedSeq(),
      );

      if (messages.length === 0) {
        break;
      }

      for (const message of messages) {
        if (this.processedTracker.isProcessed(message.seq)) {
          continue;
        }

        this.processedTracker.markProcessed(message.seq);
        this.onEvent(message);
        emitted.push(message);
      }
    }

    return emitted;
  }
}
