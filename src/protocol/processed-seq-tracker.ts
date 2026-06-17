/**
 * Tracks which sequence numbers have been fully processed.
 * Drives the RESUME cursor and duplicate detection for replay.
 */
export class ProcessedSeqTracker {
  private highestProcessedSeq: number;
  private totalProcessed = 0;

  constructor(initialHighestProcessedSeq = 0) {
    this.highestProcessedSeq = initialHighestProcessedSeq;
  }

  getHighestProcessedSeq(): number {
    return this.highestProcessedSeq;
  }

  getNextExpectedSeq(): number {
    return this.highestProcessedSeq + 1;
  }

  getProcessedCount(): number {
    return this.totalProcessed;
  }

  isProcessed(seq: number): boolean {
    return seq <= this.highestProcessedSeq;
  }

  markProcessed(seq: number): void {
    if (seq <= this.highestProcessedSeq) {
      return;
    }

    if (seq !== this.highestProcessedSeq + 1) {
      // Contiguous processing is an engine invariant.
      throw new Error(
        `cannot mark seq ${seq} processed: next expected ${this.highestProcessedSeq + 1}`,
      );
    }

    this.highestProcessedSeq = seq;
    this.totalProcessed += 1;
  }

  reset(highestProcessedSeq = 0): void {
    this.highestProcessedSeq = highestProcessedSeq;
    this.totalProcessed = 0;
  }
}
