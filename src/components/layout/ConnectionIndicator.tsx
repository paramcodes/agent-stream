"use client";

import { useConnectionPhase, useShowConnectionIndicator, useConnectionSummary } from "../../hooks/use-connection.js";
import { useSessionActions } from "../../client/use-session-actions.js";
import { formatPhase } from "../../lib/format.js";

export function ConnectionIndicator() {
  const show = useShowConnectionIndicator();
  const phase = useConnectionPhase();
  const summary = useConnectionSummary();
  const { reconnect } = useSessionActions();

  if (!show && phase === "connected") {
    return (
      <div className="flex items-center gap-2 text-xs text-emerald-700">
        <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden />
        Connected
      </div>
    );
  }

  return (
    <div
      className="flex items-center justify-between gap-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
      role="status"
    >
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" aria-hidden />
        <span className="font-medium capitalize">{formatPhase(phase)}</span>
        {summary.attempt > 0 && (
          <span className="text-amber-700">attempt {summary.attempt}</span>
        )}
        {summary.lastError && (
          <span className="truncate text-xs text-amber-800" title={summary.lastError}>
            {summary.lastError}
          </span>
        )}
      </div>
      {phase === "disconnected" && (
        <button
          type="button"
          onClick={reconnect}
          className="rounded border border-amber-400 px-2 py-1 text-xs hover:bg-amber-100"
        >
          Reconnect
        </button>
      )}
    </div>
  );
}
