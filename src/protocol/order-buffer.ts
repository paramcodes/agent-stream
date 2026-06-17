import type { ServerMessage } from "./types.js";

/**
 * Holds out-of-order events keyed by seq until the next expected sequence
 * number is available for draining.
 */
export class OrderBuffer {
  private readonly buffer = new Map<number, ServerMessage>();

  has(seq: number): boolean {
    return this.buffer.has(seq);
  }

  size(): number {
    return this.buffer.size;
  }

  /** Sorted list of buffered sequence numbers. */
  bufferedSeqs(): number[] {
    return [...this.buffer.keys()].sort((a, b) => a - b);
  }

  /**
   * Insert a message into the buffer.
   * @returns false if this seq is already buffered (duplicate while waiting).
   */
  add(message: ServerMessage): boolean {
    if (this.buffer.has(message.seq)) {
      return false;
    }
    this.buffer.set(message.seq, message);
    return true;
  }

  /**
   * Drain all contiguous messages starting at {@link nextExpectedSeq}.
   * @returns drained messages in order and the updated next expected seq.
   */
  drainFrom(nextExpectedSeq: number): {
    messages: ServerMessage[];
    nextExpectedSeq: number;
  } {
    const messages: ServerMessage[] = [];
    let cursor = nextExpectedSeq;

    while (this.buffer.has(cursor)) {
      const message = this.buffer.get(cursor);
      if (message === undefined) {
        break;
      }
      this.buffer.delete(cursor);
      messages.push(message);
      cursor += 1;
    }

    return { messages, nextExpectedSeq: cursor };
  }

  clear(): void {
    this.buffer.clear();
  }

  snapshot(): ReadonlyMap<number, ServerMessage> {
    return new Map(this.buffer);
  }
}
