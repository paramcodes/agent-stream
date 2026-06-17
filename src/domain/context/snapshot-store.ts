/**
 * Out-of-band storage for large context payloads.
 * Keeps 500KB+ snapshots out of Zustand/React render paths.
 */
export interface StoredSnapshot {
  readonly contextId: string;
  readonly seq: number;
  readonly data: Record<string, unknown>;
  readonly byteSize: number;
  readonly storedAt: number;
}

export class SnapshotStore {
  private readonly store = new Map<string, StoredSnapshot>();

  refKey(contextId: string, seq: number): string {
    return `${contextId}:${seq}`;
  }

  put(contextId: string, seq: number, data: Record<string, unknown>): string {
    const key = this.refKey(contextId, seq);
    if (this.store.has(key)) {
      return key;
    }
    const json = JSON.stringify(data);
    this.store.set(key, {
      contextId,
      seq,
      data,
      byteSize: json.length,
      storedAt: Date.now(),
    });
    return key;
  }

  get(ref: string): StoredSnapshot | undefined {
    return this.store.get(ref);
  }

  getByteSize(ref: string): number {
    return this.store.get(ref)?.byteSize ?? 0;
  }

  has(ref: string): boolean {
    return this.store.has(ref);
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    return this.store.size;
  }
}
