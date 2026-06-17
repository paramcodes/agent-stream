import { ConnectionManager } from "../connection/connection-manager.js";
import { WS_URL } from "../lib/constants.js";
import { SessionCoordinator } from "../session/session-coordinator.js";

export interface SessionRuntime {
  readonly coordinator: SessionCoordinator;
  readonly manager: ConnectionManager;
}

export function createSessionRuntime(wsUrl = WS_URL): SessionRuntime {
  const coordinator = new SessionCoordinator({ wsUrl });
  const manager = new ConnectionManager(coordinator, { url: wsUrl });
  return { coordinator, manager };
}

let singleton: SessionRuntime | null = null;

export function getSessionRuntime(): SessionRuntime {
  if (!singleton) {
    singleton = createSessionRuntime();
  }
  return singleton;
}

export function resetSessionRuntime(): void {
  if (singleton) {
    singleton.manager.disconnect();
    singleton.coordinator.reset();
    singleton = null;
  }
}
