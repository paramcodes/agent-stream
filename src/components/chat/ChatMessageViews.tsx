"use client";

import type { ToolCallSegment } from "../../domain/chat/types.js";
import { formatPhase } from "../../lib/format.js";

interface ToolCallCardProps {
  segment: ToolCallSegment;
  highlighted: boolean;
  onSelect: () => void;
}

export function ToolCallCard({ segment, highlighted, onSelect }: ToolCallCardProps) {
  const statusLabel =
    segment.status === "pending_ack"
      ? "pending ack"
      : segment.status === "waiting_result"
        ? "waiting"
        : "completed";

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`mt-2 w-full rounded border p-3 text-left text-sm ${
        highlighted
          ? "border-blue-400 bg-blue-50"
          : "border-slate-300 bg-slate-50"
      }`}
      data-call-id={segment.callId}
      data-seq={segment.seq}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-mono font-semibold text-slate-800">{segment.toolName}</span>
        <span className="rounded bg-slate-200 px-2 py-0.5 text-xs capitalize text-slate-700">
          {statusLabel}
        </span>
      </div>
      <pre className="overflow-x-auto text-xs text-slate-600">
        {JSON.stringify(segment.args, null, 2)}
      </pre>
      {segment.result && (
        <pre className="mt-2 overflow-x-auto border-t border-slate-200 pt-2 text-xs text-emerald-800">
          {JSON.stringify(segment.result, null, 2)}
        </pre>
      )}
      <div className="mt-1 text-xs text-slate-400">seq {segment.seq}</div>
    </button>
  );
}

export function TextSegmentView({
  text,
  frozen,
  startSeq,
  highlighted,
  onSelect,
}: {
  text: string;
  frozen: boolean;
  startSeq: number;
  highlighted: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`inline text-left ${highlighted ? "bg-yellow-100" : ""} ${
        frozen ? "opacity-90" : ""
      }`}
      data-seq={startSeq}
    >
      {text}
      {frozen && (
        <span className="ml-1 text-xs text-slate-400" title="frozen at tool boundary">
          ⏸
        </span>
      )}
    </button>
  );
}

export function PhaseBadge({ phase }: { phase: string }) {
  return (
    <span className="rounded bg-slate-200 px-2 py-0.5 text-xs capitalize text-slate-700">
      {formatPhase(phase)}
    </span>
  );
}
