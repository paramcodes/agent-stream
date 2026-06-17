"use client";

import { useCallback } from "react";
import type { TraceEntryKind } from "../domain/trace/types.js";
import { useSessionRuntime } from "./session-provider.js";

export function useSessionActions() {
  const { coordinator, manager } = useSessionRuntime();

  const sendMessage = useCallback(
    (content: string) => {
      const id = `u_${crypto.randomUUID()}`;
      manager.sendUserMessage(content, id);
    },
    [manager],
  );

  const setTraceFilters = useCallback(
    (types: readonly TraceEntryKind[], search: string) => {
      coordinator.setTraceFilters({ types, search });
    },
    [coordinator],
  );

  const setHighlightSeq = useCallback(
    (seq: number | null) => {
      coordinator.setHighlightSeq(seq);
    },
    [coordinator],
  );

  const setContextScrubIndex = useCallback(
    (contextId: string, index: number) => {
      coordinator.setContextScrubIndex(contextId, index);
    },
    [coordinator],
  );

  const getSnapshotData = useCallback(
    (ref: string) => coordinator.getSnapshotData(ref),
    [coordinator],
  );

  const reconnect = useCallback(() => {
    manager.connect();
  }, [manager]);

  const disconnect = useCallback(() => {
    manager.disconnect();
  }, [manager]);

  return {
    sendMessage,
    setTraceFilters,
    setHighlightSeq,
    setContextScrubIndex,
    getSnapshotData,
    reconnect,
    disconnect,
  };
}
