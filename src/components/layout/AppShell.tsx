"use client";

import { ChatPanel } from "../chat/ChatPanel.js";
import { TracePanel } from "../trace/TracePanel.js";
import { ContextPanel } from "../context/ContextPanel.js";
import { ConnectionIndicator } from "./ConnectionIndicator.js";
import { ProtocolDiagnostics } from "./ProtocolDiagnostics.js";

export function AppShell() {
  return (
    <div className="flex h-screen flex-col bg-white">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-4 py-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Agent Console</h1>
          <p className="text-xs text-slate-500">Real-time protocol-driven chat</p>
        </div>
        <div className="flex items-center gap-4">
          <ConnectionIndicator />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <TracePanel />
        <ChatPanel />
        <div className="flex min-h-0 flex-col">
          <ContextPanel />
          <div className="border-t border-slate-200 p-3">
            <ProtocolDiagnostics />
          </div>
        </div>
      </div>
    </div>
  );
}
