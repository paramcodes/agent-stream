# Agent Console

Real-time event-driven chat client for AI agent sessions over WebSocket. Survives network chaos — reordering, duplication, disconnection, and replay — without losing or corrupting state.

```
WebSocket → ConnectionManager → ProtocolEngine → Domain Reducers → Zustand Stores → React UI
```

## Architecture

Strict unidirectional pipeline with clear layer separation:

| Layer | Responsibility |
|---|---|
| **ConnectionManager** | WebSocket lifecycle, heartbeat, exponential backoff |
| **ProtocolEngine** | Seq ordering, deduplication, buffering, replay detection |
| **Domain Reducers** | Pure functions: events → renderable state |
| **Zustand Stores** | Thin state containers with selector-based subscriptions |
| **React UI** | Render only — no protocol logic |

### Pipeline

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

## State Machines

### Connection

```
disconnected ──connect()──→ connecting ──open──→ connected
                   ↑                            │
                   │          ┌──close───────────┤
                   │          │                  │
                   │          ↓                  │ reconnect
                   │    reconnecting ──open──→ resuming
                   │          ↑                  │
                   └──error───┘                  │
                                                 │ endReplay
                                                 ↓
                                            connected
```

### Conversation

```
idle ──TOKEN/MESSAGE_START──→ streaming ──TOOL_CALL──→ waiting_for_tool_result
  ↑                              │                          │
  │                              │                          │
  └───────STREAM_END─────────────┘◄────────TOOL_RESULT──────┘
```

## Key Decisions

- **Seq ordering:** `OrderBuffer` holds out-of-order events in a `Map<seq, Message>` and drains sequentially when gaps close. Every arrival permutation produces identical output. See [DECISIONS.md](./DECISIONS.md#why-ordering).
- **Deduplication:** Two-layer — `ProcessedSeqTracker` catches already-processed seqs, `OrderBuffer` catches duplicate buffered seqs. See [DECISIONS.md](./DECISIONS.md#why-deduplication).
- **Resume from `highestProcessedSeq`:** Received ≠ processed. Buffered events were never applied to domain state. On reconnect, the server replays from `highestProcessedSeq + 1`. See [DECISIONS.md](./DECISIONS.md#why-resume-from-highestprocessedseq).
- **Out-of-band snapshots:** Large context payloads (500KB+) stored outside Zustand to avoid serialization cost and unnecessary re-renders. See [DECISIONS.md](./DECISIONS.md#why-snapshots).

## Project Structure

```
stream-agent/
├── app/                          # Next.js App Router pages
│   ├── page.tsx                  # Root page → AppShell
│   └── layout.tsx                # Root layout → SessionProvider
├── src/
│   ├── client/                   # React-side entry points
│   │   ├── session-provider.tsx  # React context, mounts on client
│   │   ├── session-runtime.ts    # Wires coordinator + manager
│   │   └── use-session-actions.ts
│   ├── connection/               # Transport layer
│   │   ├── connection-manager.ts # WS lifecycle, reconnect, heartbeat
│   │   ├── websocket-transport.ts
│   │   ├── backoff.ts            # Exponential backoff schedule
│   │   └── __tests__/
│   ├── protocol/                 # Protocol engine (pure, testable)
│   │   ├── protocol-engine.ts    # Core: receive → order/dedup → emit
│   │   ├── order-buffer.ts       # Seq-gap buffer with drain
│   │   ├── processed-seq-tracker.ts
│   │   ├── messages.ts           # Validation, seq extraction
│   │   ├── types.ts
│   │   └── __tests__/
│   ├── session/                  # Orchestration layer
│   │   ├── session-coordinator.ts
│   │   └── __tests__/
│   ├── domain/                   # Domain reducers
│   │   ├── chat/
│   │   │   ├── chat-state-builder.ts  # ServerMessage → ChatState
│   │   │   ├── types.ts
│   │   │   └── __tests__/
│   │   ├── trace/
│   │   │   ├── trace-reducer.ts  # ServerMessage → TraceEntry
│   │   │   └── types.ts
│   │   └── context/
│   │       ├── context-reducer.ts
│   │       ├── snapshot-store.ts # Out-of-band large payload storage
│   │       └── types.ts
│   ├── stores/                   # Zustand stores + selectors
│   │   ├── connection-store.ts
│   │   ├── protocol-store.ts
│   │   ├── chat-store.ts
│   │   ├── trace-store.ts
│   │   ├── context-store.ts
│   │   └── selectors/
│   ├── components/               # React UI components
│   │   ├── chat/
│   │   ├── trace/
│   │   ├── context/
│   │   └── layout/
│   ├── lib/                      # Utilities
│   └── test/
├── AGENTS.md                     # AI agent operating instructions
├── ASSIGNMENT.md                 # Original assignment spec
├── DECISIONS.md                  # Design decisions
└── Architecture.md               # Detailed architecture doc
```

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Start the agent server (normal mode)
docker build -t agent-server ./agent-server
docker run -p 4747:4747 agent-server

# 3. Start the dev server
npm run dev

# 4. Open http://localhost:3000

# 5. Test chaos mode
docker run -p 4747:4747 agent-server --mode chaos
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Next.js dev server |
| `npm run build` | Production build |
| `npm run start` | Start production server |
| `npm test` | Run all tests (vitest) |
| `npm run test:watch` | Run tests in watch mode |
| `npm run typecheck` | TypeScript strict type checking |

## Testing

Tests cover all critical failure scenarios:

- **In-order processing** — sequential event flow
- **Out-of-order delivery** — reversed arrival, partial gaps, multi-drain
- **Deduplication** — after processing, while buffered, after partial drain, during replay
- **Resume / replay** — cursor correctness, overlap dedup, flush
- **Rapid tool calls** — back-to-back calls, interleaved ordering
- **Server message validation** — malformed, null, invalid seq
- **Determinism** — identical output across all arrival permutations
- **Session integration** — end-to-end event routing, replay without duplication, out-of-band snapshots, tool ack lifecycle, reconnection phase transitions

```bash
npm test
```

## Protocol

### Client → Server

| Type | Fields | Description |
|---|---|---|
| `USER_MESSAGE` | `content` | Send a message to the agent |
| `PONG` | `echo` | Respond to PING challenge |
| `RESUME` | `last_seq` | On reconnect, tell server last processed seq |
| `TOOL_ACK` | `call_id` | Acknowledge tool call card rendered |

### Server → Client

| Type | Fields | Description |
|---|---|---|
| `TOKEN` | `seq`, `text`, `stream_id` | Token chunk |
| `TOOL_CALL` | `seq`, `call_id`, `tool_name`, `args`, `stream_id` | Tool invocation |
| `TOOL_RESULT` | `seq`, `call_id`, `result`, `stream_id` | Tool result |
| `CONTEXT_SNAPSHOT` | `seq`, `context_id`, `data` | Context update |
| `PING` | `seq`, `challenge` | Heartbeat |
| `STREAM_END` | `seq`, `stream_id` | Stream complete |
| `ERROR` | `seq`, `code`, `message` | Server error |

## Screenshots

> *(Add screenshots here)*

## Technology

- **Framework:** Next.js 15 (App Router)
- **Language:** TypeScript strict (`noUncheckedIndexedAccess`)
- **State:** Zustand 5 with selector-based subscriptions
- **Styling:** Tailwind CSS 4
- **Testing:** Vitest 3
- **Zero AI SDK dependencies**

## Related Documents

- [Architecture.md](./Architecture.md) — Full system architecture and design
- [DECISIONS.md](./DECISIONS.md) — Design decisions with rationale
- [ASSIGNMENT.md](./ASSIGNMENT.md) — Original assignment specification
- [AGENTS.md](./AGENTS.md) — AI coding agent instructions
