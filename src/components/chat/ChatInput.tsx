"use client";

import { useState, type FormEvent } from "react";
import { useSessionActions } from "../../client/use-session-actions.js";

export function ChatInput() {
  const [value, setValue] = useState("");
  const { sendMessage } = useSessionActions();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      return;
    }
    sendMessage(trimmed);
    setValue("");
  }

  return (
    <form onSubmit={handleSubmit} className="border-t border-slate-200 p-4">
      <div className="flex gap-2">
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Message the agent…"
          className="min-w-0 flex-1 rounded border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
        />
        <button
          type="submit"
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          disabled={!value.trim()}
        >
          Send
        </button>
      </div>
    </form>
  );
}
