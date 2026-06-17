"use client";

import { useState } from "react";

export function JsonTree({
  value,
  name,
  depth = 0,
}: {
  value: unknown;
  name?: string;
  depth?: number;
}) {
  const [expanded, setExpanded] = useState(depth < 2);

  if (value === null) {
    return (
      <div className="font-mono text-xs text-slate-600" style={{ paddingLeft: depth * 12 }}>
        {name !== undefined && <span className="text-purple-700">{name}: </span>}
        <span className="text-slate-400">null</span>
      </div>
    );
  }

  if (typeof value !== "object") {
    return (
      <div className="font-mono text-xs text-slate-700" style={{ paddingLeft: depth * 12 }}>
        {name !== undefined && <span className="text-purple-700">{name}: </span>}
        <span className="text-emerald-800">{JSON.stringify(value)}</span>
      </div>
    );
  }

  if (Array.isArray(value)) {
    if (!expanded) {
      return (
        <button
          type="button"
          className="block font-mono text-xs text-slate-600 hover:bg-slate-100"
          style={{ paddingLeft: depth * 12 }}
          onClick={() => setExpanded(true)}
        >
          {name !== undefined && <span className="text-purple-700">{name}: </span>}
          […{value.length} items]
        </button>
      );
    }
    return (
      <div style={{ paddingLeft: depth * 12 }}>
        <button
          type="button"
          className="font-mono text-xs text-purple-700 hover:underline"
          onClick={() => setExpanded(false)}
        >
          {name !== undefined ? `${name}: ` : ""}[{value.length}]
        </button>
        {value.map((item, index) => (
          <JsonTree key={index} name={String(index)} value={item} depth={depth + 1} />
        ))}
      </div>
    );
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);

  if (!expanded) {
    return (
      <button
        type="button"
        className="block font-mono text-xs text-slate-600 hover:bg-slate-100"
        style={{ paddingLeft: depth * 12 }}
        onClick={() => setExpanded(true)}
      >
        {name !== undefined && <span className="text-purple-700">{name}: </span>}
        {`{…${keys.length} keys}`}
      </button>
    );
  }

  return (
    <div style={{ paddingLeft: depth * 12 }}>
      <button
        type="button"
        className="font-mono text-xs text-purple-700 hover:underline"
        onClick={() => setExpanded(false)}
      >
        {name !== undefined ? `${name}: ` : ""}
        {"{"}
        {keys.length}
        {"}"}
      </button>
      {keys.map((key) => (
        <JsonTree key={key} name={key} value={record[key]} depth={depth + 1} />
      ))}
    </div>
  );
}
