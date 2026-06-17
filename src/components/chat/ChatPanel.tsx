"use client";

import { MessageList } from "./MessageList.js";
import { ChatInput } from "./ChatInput.js";

export function ChatPanel() {
  return (
    <section className="flex min-h-0 flex-1 flex-col border-r border-slate-200 bg-slate-50">
      <header className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Chat</h2>
      </header>
      <MessageList />
      <ChatInput />
    </section>
  );
}
