# Agent Console — System Architecture

> Technical design for a production-grade, real-time event-driven chat client that survives chaos mode.  
> **Scope:** architecture and design only — no implementation.

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [System Architecture](#2-system-architecture)
3. [Data Model](#3-data-model)
4. [Folder Structure](#4-folder-structure)
5. [Component Responsibilities](#5-component-responsibilities)
6. [State Machine Diagrams](#6-state-machine-diagrams)
7. [Event Protocol Understanding](#7-event-protocol-understanding)
8. [Sequence Diagrams](#8-sequence-diagrams)
9. [Failure Scenarios](#9-failure-scenarios)
10. [Resume & Recovery Strategy](#10-resume--recovery-strategy)
11. [Chaos Mode Handling Strategy](#11-chaos-mode-handling-strategy)
12. [Risks and Mitigations](#12-risks-and-mitigations)
13. [Technology Choices](#13-technology-choices)

---

## 1. Executive Summary

The Agent Console is a **distributed systems frontend**: a Next.js client that maintains a deterministic, event-sourced view of an AI agent session over an unreliable WebSocket. Correctness under reordering, duplication, disconnection, and replay is the primary engineering goal — not visual polish.

The architecture enforces a strict unidirectional pipeline:

```
WebSocket Transport
        ↓
ConnectionManager (lifecycle, heartbeat, backoff)
        ↓
ProtocolEngine (ordering, dedup, seq tracking, replay)
        ↓
Domain Reducers (ChatStateBuilder, TraceReducer, ContextReducer)
        ↓
Zustand Stores (selective subscriptions)
        ↓
React UI (render-only, virtualized where needed)
```

**Core invariant:** UI state is always derivable from `(processedEvents, highestProcessedSeq)`. The DOM never leads protocol state.

---

## 2. System Architecture

### 2.1 Layered Architecture

```mermaid
flowchart TB
    subgraph Transport["Transport Layer"]
        WS[WebSocket Client]
        CM[ConnectionManager]
    end

    subgraph Protocol["Protocol Layer (pure, testable)"]
        PE[ProtocolEngine]
        OB[OrderBuffer]
        DD[Dedup Set]
        ST[SeqTracker]
    end

    subgraph Domain["Domain Layer (pure reducers)"]
        CSB[ChatStateBuilder]
        TR[TraceReducer]
        CR[ContextReducer]
    end

    subgraph State["State Layer"]
        ZC[chatStore]
        ZT[traceStore]
        ZX[contextStore]
        ZN[connectionStore]
    end

    subgraph UI["Presentation Layer"]
        Chat[ChatPanel]
        Trace[TraceTimeline]
        Ctx[ContextInspector]
        Conn[ConnectionIndicator]
    end

    WS --> CM
    CM --> PE
    PE --> OB
    PE --> DD
    PE --> ST
    PE --> CSB
    PE --> TR
    PE --> CR
    CSB --> ZC
    TR --> ZT
    CR --> ZX
    CM --> ZN
    ZC --> Chat
    ZT --> Trace
    ZX --> Ctx
    ZN --> Conn
```

### 2.2 Design Principles

| Principle | Implication |
|---|---|
| Protocol logic isolated from UI | No `useEffect` ordering/dedup in React components |
| Event-sourced state | All renderable state rebuilt from ordered event log |
| Processed ≠ Received | `highestProcessedSeq` drives RESUME; received buffer is ephemeral |
| Deterministic replay | Same event sequence → identical chat/trace/context state |
| Idempotent reducers | Duplicate or replayed events are no-ops at domain level |
| Fail closed on ambiguity | Unknown message types logged; corrupt PINGs ignored, not crashed |

### 2.3 Process Boundaries

| Boundary | Runs where | Why |
|---|---|---|
| WebSocket I/O | Browser only (client component hook) | Next.js App Router — no WS on server during SSR |
| ProtocolEngine | Browser, single worker thread | Must share main thread with React; keep hot path O(log n) |
| Heavy diffing | `requestIdleCallback` / Web Worker (optional) | 500KB context must not block token rendering |
| Trace token batching | ProtocolEngine side-channel | Avoid 30+ store updates/sec in timeline |

### 2.4 Concurrency Model

- **Single ProtocolEngine instance** per tab — no parallel processors.
- Events enter a **receive queue** (unordered), move to an **order buffer**, drain into **process queue** (strict `seq` order).
- Domain reducers run synchronously per processed event; React batches via Zustand selectors.
- **TOOL_ACK** dispatched by a separate scheduler that watches `ChatStateBuilder` output (tool cards rendered → ack), not raw TOOL_CALL receipt.

---

## 3. Data Model

### 3.1 Protocol Types (mirrored from server)

```typescript
// Server → Client (all carry seq except none — all have seq)
type ServerMessage =
  | { type: "TOKEN"; seq: number; text: string; stream_id: string }
  | { type: "TOOL_CALL"; seq: number; call_id: string; tool_name: string; args: object; stream_id: string }
  | { type: "TOOL_RESULT"; seq: number; call_id: string; result: object; stream_id: string }
  | { type: "CONTEXT_SNAPSHOT"; seq: number; context_id: string; data: object }
  | { type: "PING"; seq: number; challenge: string }
  | { type: "STREAM_END"; seq: number; stream_id: string }
  | { type: "ERROR"; seq: number; code: string; message: string };

// Client → Server (no seq)
type ClientMessage =
  | { type: "USER_MESSAGE"; content: string }
  | { type: "PONG"; echo: string }
  | { type: "RESUME"; last_seq: number }
  | { type: "TOOL_ACK"; call_id: string };
```

### 3.2 Engine Internal State

```typescript
interface ProtocolEngineState {
  highestReceivedSeq: number;      // max seq seen on wire (diagnostics only)
  highestProcessedSeq: number;     // last seq incorporated into domain state
  nextExpectedSeq: number;         // highestProcessedSeq + 1 (gap detection)
  processedSeqSet: Set<number>;    // dedup — O(1) membership
  orderBuffer: Map<number, ServerMessage>;  // seq → message, waiting for gaps
  isReplaying: boolean;            // suppress side effects during bulk replay
  pendingToolAcks: Set<string>;    // call_ids awaiting ACK dispatch
  ackedToolCalls: Set<string>;     // prevent double ACK on replay
}
```

**Order buffer data structure:** `Map<seq, message>` + `minHeap` of buffered seqs, OR a sorted array with binary search. For typical buffer depth (≤10 in chaos), a `Map` + scan for `nextExpectedSeq` is sufficient and simpler to test. For production scale, use a **min-heap keyed by seq**.

### 3.3 Chat Domain Model

```typescript
type SegmentKind = "text" | "tool_call";

interface TextSegment {
  kind: "text";
  id: string;           // stable: `${stream_id}:text:${startSeq}`
  streamId: string;
  text: string;         // accumulated tokens for this contiguous run
  startSeq: number;
  endSeq: number;
  frozen: boolean;      // true when stream paused for tool call
}

interface ToolCallSegment {
  kind: "tool_call";
  id: string;           // call_id
  callId: string;
  streamId: string;
  toolName: string;
  args: object;
  result: object | null;
  status: "pending_ack" | "waiting_result" | "completed";
  seq: number;          // TOOL_CALL seq
  resultSeq: number | null;
}

type StreamSegment = TextSegment | ToolCallSegment;

interface AgentMessage {
  id: string;           // stream_id
  streamId: string;
  role: "agent";
  segments: StreamSegment[];
  status: "streaming" | "completed" | "error";
  startSeq: number;
  endSeq: number | null;
}

interface UserMessage {
  id: string;
  role: "user";
  content: string;
  sentAt: number;
}

interface Conversation {
  messages: (UserMessage | AgentMessage)[];
  activeStreamId: string | null;
}
```

**Key design decision:** Agent responses are modeled as **ordered segments**, not a flat string. Tool calls are first-class segments inserted at the exact token boundary. This eliminates reflow: the frozen `TextSegment` is immutable; new tokens append to a *new* `TextSegment` after tool completion.

### 3.4 Trace Domain Model

```typescript
type TraceEntry =
  | { kind: "token_batch"; id: string; streamId: string; tokenCount: number; durationMs: number; text: string; startSeq: number; endSeq: number }
  | { kind: "tool_call"; id: string; callId: string; toolName: string; args: object; seq: number; linkedResultId: string | null }
  | { kind: "tool_result"; id: string; callId: string; result: object; seq: number; linkedCallId: string }
  | { kind: "context_snapshot"; id: string; contextId: string; seq: number; dataRef: string }  // data stored separately
  | { kind: "heartbeat"; id: string; seq: number; direction: "ping" | "pong"; challenge: string; corrupt: boolean }
  | { kind: "error"; id: string; seq: number; code: string; message: string }
  | { kind: "stream_end"; id: string; streamId: string; seq: number };

interface TraceState {
  entries: TraceEntry[];           // append-only, virtualized in UI
  filters: { types: string[]; search: string };
  highlightSeq: number | null;       // bidirectional link to chat
}
```

Token batching happens in `TraceReducer`: consecutive TOKEN events for the same `stream_id` collapse into one `token_batch` entry until a non-TOKEN event flushes the batch.

### 3.5 Context Domain Model

```typescript
interface ContextSnapshot {
  contextId: string;
  seq: number;
  data: object;                     // full snapshot (not a patch)
  timestamp: number;
}

interface ContextHistory {
  contextId: string;
  snapshots: ContextSnapshot[];     // ordered by seq
  currentIndex: number;             // scrubber position
}

interface ContextDiff {
  added: Record<string, unknown>;
  removed: string[];
  changed: Record<string, { before: unknown; after: unknown }>;
}

interface ContextState {
  histories: Map<string, ContextHistory>;
  activeContextId: string | null;
  computedDiff: ContextDiff | null; // diff between currentIndex and currentIndex-1
}
```

Large payloads: store raw JSON in a **ref map** outside React state; tree view reads lazily on expand. Diff computed incrementally between consecutive snapshots for the same `context_id`.

### 3.6 Connection State

```typescript
type ConnectionPhase =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "resuming";

interface ConnectionState {
  phase: ConnectionPhase;
  attempt: number;
  nextRetryAt: number | null;
  lastError: string | null;
  missedHeartbeats: number;
  url: string;
}
```

---

## 4. Folder Structure

```
stream-agent/
├── agent-server/                    # Provided — DO NOT MODIFY
│
├── app/                             # Next.js 14+ App Router
│   ├── layout.tsx
│   ├── page.tsx                     # Shell: 3-panel layout
│   └── globals.css
│
├── src/
│   ├── protocol/                    # Pure protocol layer — zero React imports
│   │   ├── types.ts                 # Message types (strict, no any)
│   │   ├── messages.ts              # Type guards, parsers
│   │   ├── order-buffer.ts          # Seq reordering buffer
│   │   ├── dedup.ts                 # Processed-seq tracking
│   │   ├── protocol-engine.ts       # Main event processor
│   │   ├── heartbeat.ts             # PING/PONG logic
│   │   └── __tests__/
│   │       ├── order-buffer.test.ts
│   │       ├── dedup.test.ts
│   │       ├── protocol-engine.test.ts
│   │       └── replay.test.ts
│   │
│   ├── connection/                  # WebSocket lifecycle
│   │   ├── connection-manager.ts    # Connect, backoff, RESUME-first
│   │   ├── backoff.ts               # Exponential: 500ms → 10s cap
│   │   └── __tests__/
│   │       └── connection-manager.test.ts
│   │
│   ├── domain/                      # Pure reducers — event → state
│   │   ├── chat/
│   │   │   ├── chat-state-builder.ts
│   │   │   ├── stream-segment.ts
│   │   │   └── __tests__/
│   │   │       ├── chat-state-builder.test.ts
│   │   │       └── tool-interleave.test.ts
│   │   ├── trace/
│   │   │   ├── trace-reducer.ts
│   │   │   ├── token-batcher.ts
│   │   │   └── __tests__/
│   │   │       └── trace-reducer.test.ts
│   │   └── context/
│   │       ├── context-reducer.ts
│   │       ├── json-diff.ts         # Structural diff for nested objects
│   │       ├── snapshot-store.ts    # Large payload ref storage
│   │       └── __tests__/
│   │           ├── json-diff.test.ts
│   │           └── context-reducer.test.ts
│   │
│   ├── stores/                      # Zustand — thin wiring to domain
│   │   ├── chat-store.ts
│   │   ├── trace-store.ts
│   │   ├── context-store.ts
│   │   ├── connection-store.ts
│   │   └── selectors.ts             # Memoized selectors for perf
│   │
│   ├── hooks/                       # React integration only
│   │   ├── use-agent-connection.ts  # Bootstraps ConnectionManager
│   │   ├── use-chat.ts
│   │   ├── use-trace.ts
│   │   └── use-context.ts
│   │
│   ├── components/
│   │   ├── layout/
│   │   │   ├── AppShell.tsx
│   │   │   └── ConnectionIndicator.tsx
│   │   ├── chat/
│   │   │   ├── ChatPanel.tsx
│   │   │   ├── MessageList.tsx      # Virtualized (@tanstack/react-virtual)
│   │   │   ├── AgentMessage.tsx
│   │   │   ├── TextSegment.tsx      # Immutable frozen text blocks
│   │   │   ├── ToolCallCard.tsx
│   │   │   └── ChatInput.tsx
│   │   ├── trace/
│   │   │   ├── TracePanel.tsx
│   │   │   ├── TraceList.tsx        # Virtualized
│   │   │   ├── TraceRow.tsx
│   │   │   ├── TokenBatchRow.tsx
│   │   │   └── TraceFilterBar.tsx
│   │   └── context/
│   │       ├── ContextPanel.tsx
│   │       ├── JsonTree.tsx         # Lazy-expand tree
│   │       ├── DiffHighlight.tsx
│   │       └── HistoryScrubber.tsx
│   │
│   └── lib/
│       ├── ids.ts                   # Stable ID generation
│       └── constants.ts             # WS URL, timing constants
│
├── public/
├── Architecture.md                  # This document
├── DECISIONS.md                     # Implementation rationale (deliverable)
├── AGENTS.md                        # Agent operating instructions
├── README.md
├── package.json
├── tsconfig.json                    # strict: true
└── vitest.config.ts
```

---

## 5. Component Responsibilities

### 5.1 Transport & Connection

| Component | Responsibility | Must NOT do |
|---|---|---|
| **WebSocket Client** | Raw send/receive JSON frames | Parse protocol, update UI |
| **ConnectionManager** | Lifecycle FSM, exponential backoff, send RESUME as first message on reconnect, delegate inbound frames to ProtocolEngine | Order events, build chat state |
| **Backoff scheduler** | 500ms → 1s → 2s → 4s → 8s → 10s (cap) | Block UI thread |

### 5.2 Protocol Layer

| Component | Responsibility | Must NOT do |
|---|---|---|
| **ProtocolEngine** | Orchestrate receive → buffer → dedup → process pipeline; track `highestProcessedSeq`; emit processed events to reducers; schedule TOOL_ACK and PONG | Touch React/DOM |
| **OrderBuffer** | Hold out-of-order messages until `nextExpectedSeq` is available; flush contiguous runs | Apply business logic |
| **Dedup** | Reject already-processed `seq` values (chaos duplicates + replay) | Drop never-seen future seqs |
| **Heartbeat handler** | Respond to valid PING within 3s; ignore corrupt PING (empty challenge); never send PONG for corrupt PING | Terminate connection on corrupt PING |
| **SeqTracker** | Maintain `highestProcessedSeq`, `highestReceivedSeq`, gap metrics | Decide rendering |

### 5.3 Domain Reducers

| Component | Responsibility | Must NOT do |
|---|---|---|
| **ChatStateBuilder** | TOKEN → append to active TextSegment; TOOL_CALL → freeze text, insert ToolCallSegment; TOOL_RESULT → complete tool, open new TextSegment; STREAM_END → mark complete | Manage WebSocket |
| **TraceReducer** | Append/batch events for timeline; link tool call ↔ result by `call_id` | Render DOM |
| **ContextReducer** | Store snapshots per `context_id`; compute diffs between consecutive snapshots | Block on large JSON parse |
| **JsonDiff** | Structural diff for nested objects (key add/remove/change) | Deep clone 500KB on every token |

### 5.4 State & UI

| Component | Responsibility | Must NOT do |
|---|---|---|
| **Zustand stores** | Hold latest domain snapshots; expose selective subscriptions | Protocol logic |
| **ChatPanel** | Render segment tree; stable keys per segment | Accumulate tokens in useState |
| **TracePanel** | Virtualized list; filter/search | Re-render full list per token |
| **ContextInspector** | Lazy tree + diff highlights + scrubber | Parse context on every render |
| **ConnectionIndicator** | Non-blocking banner within 500ms of drop | Modal that blocks interaction |

---

## 6. State Machine Diagrams

### 6.1 Connection State Machine

```mermaid
stateDiagram-v2
    [*] --> Disconnected

    Disconnected --> Connecting : user opens app / manual reconnect
    Connecting --> Connected : WS onopen
    Connecting --> Reconnecting : WS onerror / onclose

    Connected --> Reconnecting : WS drop / 3 missed PONGs / server terminate
    Connected --> Connected : normal traffic (PING/PONG, events)

    Reconnecting --> Connecting : backoff timer fires
    Connecting --> Resuming : WS onopen (had prior session)
    Connecting --> Connected : WS onopen (fresh session)

    Resuming --> Connected : replay drained, state stitched
    Resuming --> Reconnecting : replay incomplete + connection lost again

    Connected --> Disconnected : user disconnect / app unmount
    Reconnecting --> Disconnected : user cancel (optional)
```

**Transition side effects:**

| Transition | Action |
|---|---|
| → Connecting | Create WebSocket, reset attempt counter if manual |
| → Reconnecting | Show indicator ≤500ms; schedule backoff |
| → Resuming | Send `RESUME { last_seq: highestProcessedSeq }` as **first** outbound message |
| Resuming → Connected | Clear replay flag; resume TOOL_ACK scheduler |

### 6.2 Conversation (per stream_id) State Machine

```mermaid
stateDiagram-v2
    [*] --> Idle

    Idle --> Streaming : first TOKEN or TOOL_CALL for stream_id
    Streaming --> WaitingForToolResult : TOOL_CALL received (freeze text segment)
    WaitingForToolResult --> Streaming : TOOL_RESULT received (new text segment)
    Streaming --> Completed : STREAM_END received
    WaitingForToolResult --> Completed : STREAM_END (edge: server ends during tool wait)
    Completed --> [*]

    Streaming --> Streaming : TOKEN appended
    WaitingForToolResult --> WaitingForToolResult : duplicate/replayed TOOL_CALL (idempotent)
```

### 6.3 Tool Call Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Received : TOOL_CALL processed

    Received --> PendingAck : card rendered in ChatStateBuilder
    PendingAck --> AckSent : TOOL_ACK dispatched (≤2s)
    AckSent --> WaitingResult : awaiting TOOL_RESULT
    WaitingResult --> Completed : TOOL_RESULT processed
    Completed --> [*]

  note right of PendingAck
    On replay: skip ACK if call_id in ackedToolCalls
  end note

  note right of WaitingResult
  Connection drop here:
  card stays visible ("waiting")
  replay delivers TOOL_RESULT
  end note
```

### 6.4 ProtocolEngine Processing Loop

```mermaid
stateDiagram-v2
    [*] --> Receive

    Receive --> DedupCheck : message arrives
    DedupCheck --> Receive : duplicate seq (drop)
    DedupCheck --> Buffer : new seq
    Buffer --> Receive : gap exists (wait)
    Buffer --> Process : contiguous from nextExpectedSeq

    Process --> EmitReducers : apply event
    EmitReducers --> AdvanceSeq : highestProcessedSeq++
    AdvanceSeq --> Buffer : try drain more
    AdvanceSeq --> Receive : buffer empty
```

---

## 7. Event Protocol Understanding

### 7.1 Sequence Number Semantics

| Concept | Definition |
|---|---|
| `seq` | Global, monotonically increasing per server session turn. Gapless in normal mode. |
| `highestReceivedSeq` | Max `seq` observed on the wire. Informational. |
| `highestProcessedSeq` | Max `seq` safely applied to domain state. **This is the RESUME cursor.** |
| `nextExpectedSeq` | `highestProcessedSeq + 1`. Order buffer waits until this seq arrives. |

**Critical rule:** Never send `RESUME` with `highestReceivedSeq`. A message can be received but not yet processable (buffered behind a gap). Processing is the commit point.

### 7.2 Event Ordering Dependencies

| Event | Depends on | Blocks until |
|---|---|---|
| TOKEN | Prior seq for same stream processed | — |
| TOOL_CALL | Prior seq processed | Pauses TOKENs for `stream_id` (server-side) |
| TOOL_RESULT | TOOL_CALL with same `call_id` processed | — |
| CONTEXT_SNAPSHOT | Prior seq processed | Independent of stream |
| PING | Prior seq processed | Client must PONG (if valid challenge) |
| STREAM_END | All prior events for stream processed | — |
| ERROR | Prior seq processed | Does not halt stream (display only) |

### 7.3 Stream Interleaving Rules

For a given `stream_id`, the canonical segment order is:

```
[TextSegment tokens...] → [ToolCallSegment] → [ToolResult applied] → [TextSegment tokens...] → ... → [STREAM_END]
```

**Rapid tool calls (chaos):** Two TOOL_CALLs before any TOOL_RESULT means two frozen text boundaries and two stacked tool cards. Each TOOL_CALL/TOOL_RESULT pair is matched by `call_id`, not position alone.

### 7.4 Client Obligations & Timing

| Message | Trigger | Deadline | Server behavior if missed |
|---|---|---|---|
| PONG | PING with non-empty `challenge` | 3 seconds | 3 misses → connection terminated |
| TOOL_ACK | TOOL_CALL rendered | 2s (client target), 5s (server timeout) | Server sends TOOL_RESULT anyway, logs violation |
| RESUME | WebSocket reconnected | First message on new connection | Server replays `seq > last_seq` from history |

### 7.5 Known Protocol Race: TOOL_ACK Timeout

The server waits up to 5s for TOOL_ACK, then sends TOOL_RESULT regardless. If the client reconnects during this window:

1. Client may re-process TOOL_CALL on replay → must not re-send ACK (`ackedToolCalls` set).
2. TOOL_RESULT may arrive before client re-renders the card → reducer must handle result for a tool in `waiting_result` state idempotently.

Document this in DECISIONS.md — it is a deliberate protocol tension.

### 7.6 Server Session Model (observed from agent-server)

- **Single active client** — new connection replaces old.
- **Event history persists** across reconnects within a turn (until new USER_MESSAGE).
- **New USER_MESSAGE** resets `seq` and history to 0.
- **Replay on RESUME** re-sends raw historical messages (not re-generated).
- **Script does not resume** after drop — replay is sufficient for this mock server.

---

## 8. Sequence Diagrams

### 8.1 Happy Path: Stream with Tool Call

```mermaid
sequenceDiagram
    actor User
    participant UI as React UI
    participant CM as ConnectionManager
    participant PE as ProtocolEngine
    participant CSB as ChatStateBuilder
    participant WS as Agent Server

    User->>UI: Send message
    UI->>CM: sendUserMessage(content)
    CM->>WS: USER_MESSAGE

    WS-->>CM: CONTEXT_SNAPSHOT seq=1
    CM->>PE: onMessage
    PE->>PE: order, dedup, process
    PE->>CSB: apply event
    CSB->>UI: context updated

    loop Token stream
        WS-->>CM: TOKEN seq=N
        CM->>PE: onMessage
        PE->>CSB: append token
        CSB->>UI: incremental render
    end

    WS-->>CM: TOOL_CALL seq=M
    PE->>CSB: freeze text, insert tool card
    CSB->>UI: tool card visible
    PE->>CM: schedule TOOL_ACK
    CM->>WS: TOOL_ACK (≤2s)

    WS-->>CM: TOOL_RESULT seq=M+1
    PE->>CSB: complete tool, new text segment
    CSB->>UI: result shown, stream resumes

    loop Resume tokens
        WS-->>CM: TOKEN
        PE->>CSB: append to new segment
    end

    WS-->>CM: STREAM_END
    PE->>CSB: mark complete
```

### 8.2 Connection Drop & RESUME Recovery

```mermaid
sequenceDiagram
    participant CM as ConnectionManager
    participant PE as ProtocolEngine
    participant OB as OrderBuffer
    participant CSB as ChatStateBuilder
    participant WS as Agent Server
    participant UI as React UI

    Note over PE: highestProcessedSeq = 42

    WS--xCM: connection terminated (chaos drop)
    CM->>UI: Reconnecting indicator (≤500ms)
    CM->>CM: backoff 500ms → 1s → ...

    CM->>WS: new WebSocket connect
    WS-->>CM: onopen
    CM->>WS: RESUME { last_seq: 42 } (FIRST message)
    WS-->>CM: replay events seq=43..N (may be out of order)

  loop Each replayed message
        CM->>PE: onMessage
        PE->>OB: buffer if gap
        PE->>PE: dedup (skip seq ≤ 42)
        PE->>CSB: process in order
    end

    Note over CSB: State stitched — no duplicate text
    CM->>UI: Connected (indicator clears)
```

### 8.3 Chaos: Out-of-Order Delivery

```mermaid
sequenceDiagram
    participant WS as Agent Server
    participant PE as ProtocolEngine
    participant OB as OrderBuffer

    WS->>PE: TOKEN seq=5
    PE->>OB: buffer(5), nextExpected=3

    WS->>PE: TOKEN seq=3
    PE->>OB: buffer(3)
    PE->>PE: drain: process 3, 4 pending

    WS->>PE: TOKEN seq=4
    PE->>OB: buffer(4)
    PE->>PE: drain: process 3,4,5 in order

    WS->>PE: TOKEN seq=4 (duplicate)
    PE->>PE: dedup — drop
```

### 8.4 Heartbeat with Corrupt PING

```mermaid
sequenceDiagram
    participant WS as Agent Server
    participant PE as ProtocolEngine
    participant CM as ConnectionManager

    WS->>PE: PING seq=10 challenge=""
    PE->>PE: detect corrupt — log, do NOT crash
    Note over PE: No PONG sent (empty echo would fail validation)

    WS->>PE: PING seq=11 challenge="a1b2c3"
    PE->>CM: sendPong("a1b2c3")
    CM->>WS: PONG echo="a1b2c3"
```

---

## 9. Failure Scenarios

| # | Scenario | Symptom | Expected Client Behavior |
|---|---|---|---|
| F1 | Hard connection drop mid-stream | WS closes without close frame | Reconnect with backoff; RESUME from `highestProcessedSeq`; replay fills gap; no text duplication |
| F2 | Drop during tool call (before RESULT) | Tool card stuck in "waiting" | Card persists across disconnect; replayed TOOL_RESULT completes it |
| F3 | Out-of-order messages | seq 7 arrives before seq 5 | Buffer until contiguous; render in correct order |
| F4 | Duplicate messages | Same seq twice | Dedup set rejects second copy |
| F5 | Latency spike (2–8s pause) | Token burst after silence | UI shows paused stream (no spinner flicker); burst processed through order buffer |
| F6 | Rapid tool calls | 2 TOOL_CALLs, no RESULT yet | Two stacked cards; independent `call_id` tracking; streaming frozen until each resolves |
| F7 | Corrupt PING (empty challenge) | Invalid heartbeat | Log, skip PONG, do not throw; connection may survive if valid PINGs continue |
| F8 | 500KB+ CONTEXT_SNAPSHOT | Large JSON parse | Off-main-thread parse or chunked; lazy tree; chat streaming unaffected |
| F9 | TOOL_ACK timeout (server-side) | RESULT arrives without client ACK | Client still renders result; log may show violation — optimize ACK path to <2s |
| F10 | RESUME with stale `last_seq` | Server replays too much | Dedup prevents double-application; state unchanged for replayed events |
| F11 | RESUME with future `last_seq` | Server replays nothing | Client retains local state; awaits new events (should not happen if cursor correct) |
| F12 | New USER_MESSAGE during reconnect | Turn reset server-side | Client must reset local seq tracking and conversation for new turn |
| F13 | Connection replaced (server accepts new WS) | Old socket dies | Treat as drop; reconnect; RESUME |
| F14 | Malformed JSON frame | Parse error | Log, skip frame, do not crash |
| F15 | ERROR event mid-stream | Server error message | Display in trace + inline error badge; stream may continue |

---

## 10. Resume & Recovery Strategy

### 10.1 What to Persist (in-memory only for this assignment)

| Data | Persist? | Rationale |
|---|---|---|
| `highestProcessedSeq` | Yes — critical | RESUME cursor |
| `processedSeqSet` (or compact bitset) | Yes | Dedup on replay |
| `ackedToolCalls` | Yes | Prevent duplicate TOOL_ACK |
| Conversation domain state | Yes | UI continuity during reconnect |
| Order buffer (unprocessed) | Optional | Cleared on disconnect; replay refills |
| `highestReceivedSeq` | No | Not used for recovery |

No localStorage required — server holds canonical history for the current turn.

### 10.2 Recovery Algorithm

```
onDisconnect:
  1. Freeze ProtocolEngine processing (reject or buffer inbound if racing)
  2. Preserve highestProcessedSeq, domain state, ackedToolCalls
  3. Transition connection FSM → Reconnecting
  4. Show non-blocking indicator

onReconnect (WebSocket onopen):
  1. Send RESUME { last_seq: highestProcessedSeq } — MUST be first outbound frame
  2. Set isReplaying = true
  3. Do NOT reset domain state

onReplayMessage(msg):
  1. Enter standard receive pipeline (order buffer + dedup)
  2. Dedup rejects seq ≤ highestProcessedSeq already in set
  3. Process new events through reducers idempotently

onReplayComplete (buffer empty, no pending gaps):
  1. Set isReplaying = false
  2. Re-evaluate pending TOOL_ACKs for tools in pending_ack state
  3. Transition → Connected
```

### 10.3 Idempotency Guarantees

| Event | Idempotent strategy |
|---|---|
| TOKEN | Append only if `seq` not yet applied to segment; text dedup by seq boundary |
| TOOL_CALL | Ignore if `call_id` already exists in segments |
| TOOL_RESULT | Ignore if tool already `completed` |
| CONTEXT_SNAPSHOT | Upsert by `(context_id, seq)` — same seq is deduped |
| STREAM_END | Ignore if stream already `completed` |
| PING | Process each unique seq once; PONG only on first valid processing |

### 10.4 Processed vs Received — Worked Example

```
Events arrive: TOKEN seq=5 (received)
Buffer state: seq 3,4 missing → NOT processed
highestReceivedSeq = 5
highestProcessedSeq = 2  ← RESUME sends last_seq=2

Connection drops.

On reconnect, server replays seq=3,4,5.
Client dedup: 3,4 applied; 5 already received but if not processed, now processed once.
Final highestProcessedSeq = 5.
```

---

## 11. Chaos Mode Handling Strategy

### 11.1 Defense-in-Depth Layers

```mermaid
flowchart LR
    A[Raw WS Frame] --> B[JSON Parse Guard]
    B --> C[Type Guard]
    C --> D[Dedup Layer]
    D --> E[Order Buffer]
    E --> F[Domain Reducers]
    F --> G[Virtualized UI]
```

| Chaos behavior | Layer | Strategy |
|---|---|---|
| Connection drop | ConnectionManager | Exponential backoff; RESUME-first; preserve domain state |
| Out-of-order | OrderBuffer | Hold until `nextExpectedSeq`; never render out of order |
| Duplicates | Dedup | `Set<seq>` at protocol layer; idempotent reducers as backup |
| Latency spike | UI + ProtocolEngine | No timeout-based re-fetch; await events; optional "paused" subtle indicator on active stream |
| Rapid tool calls | ChatStateBuilder | Queue of tool segments per `stream_id`; match RESULT by `call_id` |
| Corrupt PING | Heartbeat handler | Validate `challenge.length > 0` before PONG; log and continue |
| Oversized context | ContextReducer + UI | `requestIdleCallback` parse; store in ref map; virtualized tree; diff only on scrub |

### 11.2 Chaos-Specific Invariants to Test

1. **Duplicate TOKEN same seq** → text length unchanged after second copy.
2. **Reversed TOKEN batch** → final text matches server canonical order.
3. **Drop at seq=N, replay from N-1** → no missing tokens, no duplicates.
4. **Two TOOL_CALLs, results reversed** → cards update by `call_id`, not arrival order.
5. **Corrupt PING during active stream** → stream continues; valid PING still gets PONG.

### 11.3 Performance Under Chaos Burst

After latency spike, multiple tokens may arrive in one event loop tick:

- ProtocolEngine drains buffer synchronously through reducers.
- ChatStateBuilder batches segment text updates per animation frame (`requestAnimationFrame` coalesce) — optional optimization, not a substitute for correct ordering.
- TraceReducer batches into one `token_batch` update per drain cycle.
- React re-renders scoped via Zustand selectors (`activeMessage.segments` only).

---

## 12. Risks and Mitigations

| Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|
| **Using `highestReceivedSeq` for RESUME** | Missing or duplicate content after reconnect | High (common bug) | Single source of truth: `highestProcessedSeq`; code review + unit test |
| **Flat string token accumulation** | Layout shift, duplication on tool resume | High | Segment-based model with frozen TextSegments |
| **Protocol logic in React effects** | Untestable, race-prone | High | Pure ProtocolEngine module with 100% unit test coverage on ordering |
| **Re-rendering trace on every token** | UI jank at 30+ events/sec | High | Token batching in TraceReducer + virtualized list |
| **Synchronous 500KB JSON parse** | Tab freeze | Medium (chaos) | Deferred parse, lazy tree, Web Worker for diff |
| **Double TOOL_ACK on replay** | Server log violations | Medium | `ackedToolCalls` persisted set; skip ACK if already sent |
| **PONG for corrupt PING** | Wrong challenge logged | Medium | Guard on empty challenge — no PONG |
| **Gap starvation** | Buffer grows if seq permanently lost | Low (server is gapless) | Timeout watchdog logging; server history replay fills gaps on RESUME |
| **Memory growth in trace** | Long sessions exhaust memory | Low | Cap trace entries or paginate; for assignment scope, virtualize DOM not data |
| **Zustand over-subscription** | Unnecessary re-renders | Medium | Granular selectors per panel |
| **New USER_MESSAGE during replay** | State corruption | Low | Reset engine state on USER_MESSAGE send; await clean Connected phase |
| **TOOL_ACK 2s vs render latency** | Server violation logged | Medium | Dispatch ACK when reducer emits tool card, not when DOM paints; 2s buffer is safe |
| **Assuming single tool call in flight** | Broken rapid-tool chaos | Medium | Tool segment queue per stream, keyed by `call_id` |

### 12.1 Scaling Considerations (documented for DECISIONS.md)

**50 concurrent streams (ops dashboard):**

- One ProtocolEngine per stream (isolation).
- Shared worker pool for ordering/dedup.
- Virtualize all lists; no cross-stream global trace without pagination.
- `highestProcessedSeq` per stream.

**100x longer responses (document generation):**

- Do not store full text in React state — use rope/segment chunks with stable IDs.
- Incremental rendering with windowed viewport only.
- Trace: sample/token-batch more aggressively; full text on expand only.
- Context diff: structural diff on hash-changed subtrees only.

---

## 13. Technology Choices

| Choice | Selection | Rationale |
|---|---|---|
| Framework | Next.js 14+ App Router | Assignment requirement |
| Language | TypeScript strict | Assignment requirement; catches protocol shape errors |
| State management | Zustand | Lightweight selectors, minimal boilerplate, good perf for high-frequency token updates |
| Virtualization | `@tanstack/react-virtual` | Trace timeline + large message lists |
| Testing | Vitest | Fast unit tests for pure protocol/domain modules |
| Styling | Tailwind CSS | Rapid layout, stable spacing for tool cards (no reflow) |
| Diff | Custom structural diff | Control over perf; avoid diffing 500KB with generic deep-diff on main thread |

### 13.1 Rendering Strategy for Tool Call Interruptions

1. **Freeze** current `TextSegment` (`frozen: true`) — no further token appends.
2. **Insert** `ToolCallSegment` as sibling in `segments[]`.
3. On TOOL_RESULT, **create new** `TextSegment` for subsequent tokens (do not mutate frozen segment).
4. CSS: `content-visibility: auto` on completed segments; `min-height` on tool card slot to prevent collapse flicker.
5. React keys: `call_id` for tools, `${stream_id}:${startSeq}` for text — stable across reconnect.

---

## Appendix A: Verification Checklist

Use `GET http://localhost:4747/log` after test sessions:

- [ ] All PONG entries show `verdict: "ok"` for valid challenges
- [ ] No PONG sent for corrupt PING (may show as missed on server — acceptable if connection survives)
- [ ] TOOL_ACK within 5s for every TOOL_CALL
- [ ] RESUME `last_seq` matches client's last processed event before drop
- [ ] No duplicate text in rendered output vs server history

## Appendix B: Architecture ↔ Assignment Task Mapping

| Task | Primary components |
|---|---|
| Task 1 — Streaming chat + tools | ChatStateBuilder, TextSegment, ToolCallCard, ProtocolEngine |
| Task 2 — Trace timeline | TraceReducer, TokenBatcher, TraceList (virtualized) |
| Task 3 — Context inspector | ContextReducer, JsonDiff, JsonTree, HistoryScrubber |
| Task 4 — Reconnection | ConnectionManager, ProtocolEngine resume path, ConnectionIndicator |
| Task 5 — Chaos survival | OrderBuffer, Dedup, Heartbeat handler, all of the above |

---

*This document is the canonical architecture reference. Implementation decisions and trade-off rationale belong in `DECISIONS.md`.*
