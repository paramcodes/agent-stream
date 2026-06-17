"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { createSessionRuntime, type SessionRuntime } from "./session-runtime";

const SessionContext = createContext<SessionRuntime | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const runtimeRef = useRef<SessionRuntime | null>(null);
  if (!runtimeRef.current) {
    runtimeRef.current = createSessionRuntime();
  }
  const runtime = runtimeRef.current;

  useEffect(() => {
    runtime.manager.connect();
    return () => {
      runtime.manager.disconnect();
    };
  }, [runtime]);

  return (
    <SessionContext.Provider value={runtime}>{children}</SessionContext.Provider>
  );
}

export function useSessionRuntime(): SessionRuntime {
  const runtime = useContext(SessionContext);
  if (!runtime) {
    throw new Error("useSessionRuntime must be used within SessionProvider");
  }
  return runtime;
}
