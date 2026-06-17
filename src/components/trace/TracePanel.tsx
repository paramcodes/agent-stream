"use client";

import { useFilteredTraceEntries, useTraceFilters, useTraceHighlightSeq } from "../../hooks/use-trace.js";
import { useSessionActions } from "../../client/use-session-actions.js";
import type { TraceEntryKind } from "../../domain/trace/types.js";
import { TraceFilterBar, TraceList } from "./TraceViews.js";

export function TracePanel() {
  const entries = useFilteredTraceEntries();
  const filters = useTraceFilters();
  const highlightSeq = useTraceHighlightSeq();
  const { setTraceFilters } = useSessionActions();

  return (
    <section className="flex min-h-0 w-80 flex-col border-r border-slate-200 bg-white">
      <header className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Trace Timeline</h2>
        <p className="text-xs text-slate-500">{entries.length} events</p>
      </header>
      <TraceFilterBar
        activeTypes={filters.types}
        search={filters.search}
        onChange={(types: TraceEntryKind[], search: string) => setTraceFilters(types, search)}
      />
      <TraceList entries={entries} highlightSeq={highlightSeq} />
    </section>
  );
}
