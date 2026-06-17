"use client";

import type { TraceEntry, TraceEntryKind } from "../../domain/trace/types.js";
import { useSessionActions } from "../../client/use-session-actions.js";
import { formatBytes } from "../../lib/format.js";

const ALL_TYPES: TraceEntryKind[] = [
  "token_batch",
  "tool_call",
  "tool_result",
  "context_snapshot",
  "heartbeat",
  "error",
  "stream_end",
];

export function TraceFilterBar({
  activeTypes,
  search,
  onChange,
}: {
  activeTypes: readonly TraceEntryKind[];
  search: string;
  onChange: (types: TraceEntryKind[], search: string) => void;
}) {
  function toggleType(type: TraceEntryKind) {
    const next = activeTypes.includes(type)
      ? activeTypes.filter((t) => t !== type)
      : [...activeTypes, type];
    onChange(next, search);
  }

  return (
    <div className="space-y-2 border-b border-slate-200 p-3">
      <input
        type="search"
        value={search}
        onChange={(e) => onChange([...activeTypes], e.target.value)}
        placeholder="Search trace…"
        className="w-full rounded border border-slate-300 px-2 py-1 text-xs focus:border-blue-500 focus:outline-none"
      />
      <div className="flex flex-wrap gap-1">
        {ALL_TYPES.map((type) => {
          const active = activeTypes.length === 0 || activeTypes.includes(type);
          return (
            <button
              key={type}
              type="button"
              onClick={() => toggleType(type)}
              className={`rounded px-2 py-0.5 text-xs ${
                active
                  ? "bg-slate-700 text-white"
                  : "bg-slate-200 text-slate-600 line-through"
              }`}
            >
              {type}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TraceRow({
  entry,
  highlighted,
  onSelect,
}: {
  entry: TraceEntry;
  highlighted: boolean;
  onSelect: () => void;
}) {
  const base = `block w-full rounded border px-2 py-1.5 text-left text-xs ${
    highlighted ? "border-blue-400 bg-blue-50" : "border-transparent hover:bg-slate-100"
  }`;

  switch (entry.kind) {
    case "token_batch":
      return (
        <button type="button" className={base} onClick={onSelect}>
          <span className="font-mono text-slate-500">seq {entry.startSeq}–{entry.endSeq}</span>
          {" "}
          <span className="font-semibold">tokens</span> ×{entry.tokenCount} ({entry.durationMs}ms)
          <details className="mt-1">
            <summary className="cursor-pointer text-slate-500">text</summary>
            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap text-slate-700">
              {entry.text}
            </pre>
          </details>
        </button>
      );
    case "tool_call":
      return (
        <button type="button" className={`${base} border-l-2 border-l-orange-400`} onClick={onSelect}>
          <span className="font-mono text-slate-500">seq {entry.seq}</span>{" "}
          <span className="font-semibold text-orange-800">TOOL_CALL</span> {entry.toolName}
          <span className="text-slate-400"> ({entry.callId})</span>
        </button>
      );
    case "tool_result":
      return (
        <button type="button" className={`${base} ml-3 border-l-2 border-l-emerald-400`} onClick={onSelect}>
          <span className="font-mono text-slate-500">seq {entry.seq}</span>{" "}
          <span className="font-semibold text-emerald-800">TOOL_RESULT</span>
          <span className="text-slate-400"> ({entry.callId})</span>
        </button>
      );
    case "context_snapshot":
      return (
        <button type="button" className={base} onClick={onSelect}>
          <span className="font-mono text-slate-500">seq {entry.seq}</span>{" "}
          <span className="font-semibold">CONTEXT</span> {entry.contextId}
          <span className="text-slate-400"> ({formatBytes(entry.byteSize)})</span>
        </button>
      );
    case "heartbeat":
      return (
        <button type="button" className={base} onClick={onSelect}>
          <span className="font-mono text-slate-500">seq {entry.seq}</span>{" "}
          <span className="font-semibold">{entry.direction.toUpperCase()}</span>
          {entry.corrupt && <span className="text-red-600"> corrupt</span>}
          {entry.challenge && (
            <span className="text-slate-400"> {entry.challenge}</span>
          )}
        </button>
      );
    case "error":
      return (
        <button type="button" className={`${base} text-red-700`} onClick={onSelect}>
          <span className="font-mono text-slate-500">seq {entry.seq}</span> ERROR {entry.code}:{" "}
          {entry.message}
        </button>
      );
    case "stream_end":
      return (
        <button type="button" className={base} onClick={onSelect}>
          <span className="font-mono text-slate-500">seq {entry.seq}</span> STREAM_END{" "}
          {entry.streamId}
        </button>
      );
    default:
      return null;
  }
}

export function TraceList({
  entries,
  highlightSeq,
}: {
  entries: readonly TraceEntry[];
  highlightSeq: number | null;
}) {
  const { setHighlightSeq } = useSessionActions();

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-2 font-mono">
      {entries.length === 0 && (
        <p className="p-2 text-xs text-slate-500">No trace events yet.</p>
      )}
      {entries.map((entry) => {
        const seq = "seq" in entry ? entry.seq : null;
        const highlighted = highlightSeq !== null && seq === highlightSeq;
        return (
          <TraceRow
            key={entry.id}
            entry={entry}
            highlighted={highlighted}
            onSelect={() => {
              if (seq !== null) {
                setHighlightSeq(seq);
              }
            }}
          />
        );
      })}
    </div>
  );
}
