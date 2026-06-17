"use client";

import {
  useBufferedCount,
  useHighestProcessedSeq,
  useIsReplaying,
  useProtocolDiagnostics,
} from "../../hooks/use-protocol.js";

export function ProtocolDiagnostics() {
  const diagnostics = useProtocolDiagnostics();
  const buffered = useBufferedCount();
  const isReplaying = useIsReplaying();
  const processed = useHighestProcessedSeq();

  return (
    <div className="rounded border border-slate-200 bg-slate-50 p-3 text-xs font-mono text-slate-700">
      <div className="mb-2 font-sans text-sm font-semibold text-slate-900">
        Protocol
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        <dt className="text-slate-500">processed seq</dt>
        <dd>{processed}</dd>
        <dt className="text-slate-500">received seq</dt>
        <dd>{diagnostics.highestReceivedSeq}</dd>
        <dt className="text-slate-500">next expected</dt>
        <dd>{diagnostics.nextExpectedSeq}</dd>
        <dt className="text-slate-500">buffered</dt>
        <dd>{buffered}</dd>
        <dt className="text-slate-500">replaying</dt>
        <dd>{isReplaying ? "yes" : "no"}</dd>
        <dt className="text-slate-500">duplicates</dt>
        <dd>{diagnostics.duplicateCount}</dd>
      </dl>
    </div>
  );
}
