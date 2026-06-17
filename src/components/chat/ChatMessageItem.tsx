"use client";

import type { AgentMessage, ChatMessage, UserMessage } from "../../domain/chat/types.js";
import { useSessionActions } from "../../client/use-session-actions.js";
import { PhaseBadge, TextSegmentView, ToolCallCard } from "./ChatMessageViews.js";

function UserMessageView({ message }: { message: UserMessage }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-lg bg-blue-600 px-4 py-2 text-sm text-white">
        {message.content}
      </div>
    </div>
  );
}

function AgentMessageView({
  message,
  highlightSeq,
}: {
  message: AgentMessage;
  highlightSeq: number | null;
}) {
  const { setHighlightSeq } = useSessionActions();

  return (
    <div className="flex justify-start">
      <div className="max-w-[90%] rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900">
        <div className="mb-2 flex items-center gap-2">
          <span className="text-xs font-semibold uppercase text-slate-500">Agent</span>
          <PhaseBadge phase={message.status} />
        </div>
        <div className="leading-relaxed">
          {message.segments.map((segment) => {
            if (segment.kind === "text") {
              const highlighted =
                highlightSeq !== null &&
                highlightSeq >= segment.startSeq &&
                highlightSeq <= segment.endSeq;
              return (
                <TextSegmentView
                  key={segment.id}
                  text={segment.text}
                  frozen={segment.frozen}
                  startSeq={segment.startSeq}
                  highlighted={highlighted}
                  onSelect={() => setHighlightSeq(segment.startSeq)}
                />
              );
            }
            return (
              <ToolCallCard
                key={segment.id}
                segment={segment}
                highlighted={highlightSeq === segment.seq}
                onSelect={() => setHighlightSeq(segment.seq)}
              />
            );
          })}
        </div>
        {message.errorMessage && (
          <div className="mt-2 text-xs text-red-600">{message.errorMessage}</div>
        )}
      </div>
    </div>
  );
}

export function ChatMessageItem({
  message,
  highlightSeq,
}: {
  message: ChatMessage;
  highlightSeq: number | null;
}) {
  if (message.role === "user") {
    return <UserMessageView message={message} />;
  }
  return <AgentMessageView message={message} highlightSeq={highlightSeq} />;
}
