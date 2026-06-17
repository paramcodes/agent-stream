# Design Decisions

## Why Ordering

**Problem:** WebSocket frames can arrive out of order. The server may send seq 3 before seq 2 due to network jitter, multiplexing, or intermediate proxies. Processing events out of seq order would produce corrupted chat state (text segments with wrong token order, tool results before their calls).

**Solution:** `OrderBuffer` holds out-of-order events in a `Map<seq, ServerMessage>` and drains them sequentially. The engine only emits events to downstream reducers in strict seq order. A gap (missing seq N) prevents seq N+1 from being processed until N arrives.

**Why this approach:**
- The buffer is O(1) insert/lookup with `Map`, and drain is O(k) where k is the contiguous run — fast in practice since gaps are usually small.
- No timers or timeouts. We don't speculate on "stale" gaps; we wait deterministically for the missing seq. This avoids Heisenbugs where network latency determines state.
- The determinism test (`protocol-engine.test.ts:374`) proves that every arrival permutation of the same set of events produces identical output.
- Partial draining (drain up to a gap, leave later events buffered) is handled naturally — no complex state tracking.

**Trade-off:** Memory for the buffer. In chaos mode, an early seq could be delayed arbitrarily, accumulating buffered events. Accepted because: (a) snapshots bound memory pressure, (b) replay replaces the buffer with a clean stream, (c) without ordering the state is simply wrong.

---

## Why Deduplication

**Problem:** Duplicate events arrive from two sources: (1) network-level retransmission (TCP retries, WebSocket proxy resends), (2) replay — the server resends seqs the client already processed after a reconnect.

**Solution:** Two-layer dedup in `ProtocolEngine.receive()`:

1. **ProcessedSeqTracker** — If `seq <= highestProcessedSeq`, the event was already incorporated into downstream state. Rejected as `"duplicate"`.
2. **OrderBuffer** — If the event's seq is already in the buffer, it's a duplicate of a not-yet-processed event. Rejected as `"duplicate"`.

**Why both layers:**
- The processed tracker catches replayed events that overlap with already-processed history.
- The order buffer catches duplicates within the same connection that arrive before the gap closes.
- The `onDuplicate` callback provides observability (`protocolStore.duplicateCount`) so chaos-mode debugging is possible.
- Test coverage includes: duplicate after processing, duplicate while buffered, duplicate after partial drain, duplicate during replay.

**Why not use a Bloom filter or TTL-based set:**
- The seq space is monotonic and compact. A simple integer comparison + a Map keyed by seq is cheaper and perfectly accurate.
- TTL-based dedup would introduce timing dependencies — the same event might be accepted or rejected depending on clock skew.

---

## Why Resume from `highestProcessedSeq` (Not `highestReceivedSeq`)

**Invariant:** `highestReceivedSeq` tracks the largest seq number seen on the wire. `highestProcessedSeq` tracks the largest seq that has been emitted to domain reducers and incorporated into state.

**Consider this scenario:**
```
receive seq 3  → buffer (gap at 1)
receive seq 1  → process 1
receive seq 2  → process 2, then drain 3
                 → highestReceivedSeq = 3
                 → highestProcessedSeq = 3
```
So far they match. But:

```
receive seq 4  → buffer
receive seq 5  → buffer (gap at 3)
receive seq 6  → buffer
```

Now `highestReceivedSeq = 6` but `highestProcessedSeq = 3`. If we resume from `highestReceivedSeq = 6`, we tell the server "I've seen everything up to 6" — but we never processed 4, 5, 6. The server skips them on replay and they are lost forever.

**This is tested explicitly** (`protocol-engine.test.ts:171`): after receiving seq 2 but having processed seq 0, `getResumeLastSeq()` returns 0, not 2.

**Why not store the buffer seqs and restore them on reconnect:**
- The server is the source of truth. After a disconnect, the buffer is stale — the server may have produced new events, and our buffer may contain events the server has now superseded.
- Session-level `reset()` in `submitUserMessage` clears the engine entirely, including the buffer. This is correct: a new user message starts a new conversation turn; the server replays from scratch for that turn.
- Simplicity: the protocol engine has no persistence. On reconnect, the server replays from `highestProcessedSeq + 1` and the engine starts fresh.

**The recovery rule:**
> Resume from `highestProcessedSeq`. Never resume from `highestReceivedSeq`. Received ≠ Processed. Processed == Safely Incorporated Into State.

---

## Why Snapshots

**Problem:** Context snapshots can be 500KB+ of structured data. Putting this into Zustand would: (a) serialize/deserialize large blobs on every store read, (b) trigger React re-renders through the entire context panel tree, (c) make store devtools unusable.

**Solution:** `SnapshotStore` — a standalone `Map<refKey, object>` outside of the state management pipeline. The Zustand context store only holds metadata (a `dataRef` string + `byteSize`). The actual payload is fetched on demand via `coordinator.getSnapshotData(ref)`.

**Why out-of-band storage:**
- Zustand stores are read by React components via selectors. Large payloads in the store mean every subscriber re-renders when the store reference changes — even if they only read metadata.
- The `replace()` action in `contextStore` uses `{ ...state, histories: { ...state.histories } }` — shallow cloning. If snapshot data were in the store, we'd copy 500KB objects on every update.
- The snapshot metadata alone supports all UI features: history scrubber, byte-size display, current index. The full payload is only loaded when the user inspects a specific snapshot.
- Diff computation is deferred to `requestIdleCallback` for large snapshots (>100KB), avoiding frame drops.

**Why ChatStateBuilder snapshots (`.snapshot()` / `.restore()`):**
- The chat state builder tracks `appliedSeqs` to prevent double-application during replay. This set is reconstructable from events but at O(n) cost per event. A snapshot memoizes it at O(1).
- `recover(snapshot, newEvents)` allows efficient replay: restore to the snapshot state, then apply only the new events. Without snapshots, every replay would re-process all events from the start of the conversation.
- Snapshot format is versioned (`version: 1`) so future schema migrations are possible.

**Limitation accepted:** Snapshots capture in-memory state only. If the page is hard-refreshed, all state is lost. The server is the durable source of truth. Client-side snapshots exist solely for performance within a session.
