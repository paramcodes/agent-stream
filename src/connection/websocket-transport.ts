import type { WebSocketFactory, WebSocketLike } from "./types.js";

export function createBrowserWebSocketFactory(): WebSocketFactory {
  return (url: string) => {
    if (typeof WebSocket === "undefined") {
      throw new Error("WebSocket is not available in this environment");
    }
    const ws = new WebSocket(url);
    return ws as unknown as WebSocketLike;
  };
}

export function safeSend(ws: WebSocketLike | null, data: string): boolean {
  if (!ws || ws.readyState !== 1) {
    return false;
  }
  try {
    ws.send(data);
    return true;
  } catch {
    return false;
  }
}
