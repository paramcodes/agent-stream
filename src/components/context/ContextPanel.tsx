"use client";

import {
  useActiveContextHistory,
  useActiveContextId,
  useContextDiff,
  useContextScrubIndex,
  useCurrentSnapshotMeta,
  useIsContextDiffLoading,
} from "../../hooks/use-context.js";
import { useSessionActions } from "../../client/use-session-actions.js";
import { formatBytes } from "../../lib/format.js";
import { JsonTree } from "./JsonTree.js";

export function ContextPanel() {
  const contextId = useActiveContextId();
  const history = useActiveContextHistory();
  const meta = useCurrentSnapshotMeta();
  const scrubIndex = useContextScrubIndex();
  const diff = useContextDiff();
  const isDiffLoading = useIsContextDiffLoading();
  const { getSnapshotData, setContextScrubIndex } = useSessionActions();

  const data = meta ? getSnapshotData(meta.dataRef) : null;
  const snapshotCount = history?.snapshots.length ?? 0;

  return (
    <section className="flex min-h-0 w-96 flex-col bg-white">
      <header className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Context Inspector</h2>
        {contextId && (
          <p className="truncate text-xs text-slate-500">{contextId}</p>
        )}
      </header>

      {!contextId || !history ? (
        <p className="p-4 text-sm text-slate-500">No context snapshots yet.</p>
      ) : (
        <>
          <div className="border-b border-slate-200 p-3">
            <label className="mb-1 block text-xs text-slate-600">
              History ({scrubIndex + 1} / {snapshotCount})
            </label>
            <input
              type="range"
              min={0}
              max={Math.max(0, snapshotCount - 1)}
              value={scrubIndex}
              onChange={(e) => setContextScrubIndex(contextId, Number(e.target.value))}
              className="w-full"
            />
            {meta && (
              <p className="mt-1 text-xs text-slate-500">
                seq {meta.seq} · {formatBytes(meta.byteSize)}
              </p>
            )}
          </div>

          {isDiffLoading && (
            <p className="px-3 py-2 text-xs text-slate-500">Computing diff…</p>
          )}

          {diff && (
            <div className="max-h-32 overflow-auto border-b border-slate-200 p-3 text-xs">
              <div className="mb-1 font-semibold text-slate-700">Changes</div>
              {Object.keys(diff.added).length > 0 && (
                <div className="text-emerald-700">
                  + {Object.keys(diff.added).join(", ")}
                </div>
              )}
              {diff.removed.length > 0 && (
                <div className="text-red-700">− {diff.removed.join(", ")}</div>
              )}
              {Object.keys(diff.changed).length > 0 && (
                <div className="text-amber-700">
                  ~ {Object.keys(diff.changed).join(", ")}
                </div>
              )}
              {Object.keys(diff.added).length === 0 &&
                diff.removed.length === 0 &&
                Object.keys(diff.changed).length === 0 && (
                  <div className="text-slate-500">No changes</div>
                )}
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-auto p-3">
            {data ? (
              <JsonTree value={data} />
            ) : (
              <p className="text-xs text-slate-500">Loading snapshot…</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
