import { useEffect, useRef, useState } from 'react';

/**
 * Live updates for a game: one WebSocket per open game page. The server only says
 * "something changed" (and how many people are watching); the page then reloads the game,
 * so the socket never carries scores. Reconnects with backoff; polling stays as a fallback.
 */
export function useLive(
  gameId: string,
  onChange: () => void,
): { viewers: number; connected: boolean } {
  const [viewers, setViewers] = useState(0);
  const [connected, setConnected] = useState(false);
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let stopped = false;
    let retry = 1000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      if (stopped || typeof WebSocket === 'undefined') return;
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/api/live?game=${encodeURIComponent(gameId)}`);
      ws.onopen = () => {
        retry = 1000;
        setConnected(true);
      };
      ws.onmessage = (m) => {
        try {
          const msg = JSON.parse(String(m.data)) as { type: string; count?: number };
          if (msg.type === 'viewers') setViewers(msg.count ?? 0);
          if (msg.type === 'changed') cb.current();
        } catch {
          /* ignore */
        }
      };
      ws.onclose = () => {
        setConnected(false);
        if (stopped) return;
        timer = setTimeout(open, retry);
        retry = Math.min(retry * 2, 30_000);
      };
    };
    open();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [gameId]);

  return { viewers, connected };
}
