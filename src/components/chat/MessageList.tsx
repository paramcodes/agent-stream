"use client";

import { useRef, useEffect } from "react";
import { useMessages, useConversationPhase, useChatHighlightSeq } from "../../hooks/use-chat.js";
import { ChatMessageItem } from "./ChatMessageItem.js";
import { PhaseBadge } from "./ChatMessageViews.js";

export function MessageList() {
  const messages = useMessages();
  const phase = useConversationPhase();
  const highlightSeq = useChatHighlightSeq();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, phase]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
      {messages.length === 0 && (
        <p className="text-center text-sm text-slate-500">
          Send a message to start. Try keywords: report, analyze, schema, hello
        </p>
      )}
      {messages.map((message) => (
        <ChatMessageItem
          key={message.id}
          message={message}
          highlightSeq={highlightSeq}
        />
      ))}
      <div className="flex items-center gap-2 px-1">
        <PhaseBadge phase={phase} />
      </div>
      <div ref={bottomRef} />
    </div>
  );
}
