import { useEffect, useRef } from "react";

const SYNC_DEBOUNCE_MS = 160;

export function useRealtimeSync(onSync: () => void, enabled = true) {
  const onSyncRef = useRef(onSync);
  onSyncRef.current = onSync;

  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") return;

    let closed = false;
    let openedOnce = false;
    let timer: number | null = null;

    const scheduleSync = () => {
      if (closed) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        if (!closed) onSyncRef.current();
      }, SYNC_DEBOUNCE_MS);
    };

    const source = new EventSource("/api/events");
    source.addEventListener("connected", () => {
      if (openedOnce) scheduleSync();
      openedOnce = true;
    });
    source.addEventListener("change", () => {
      scheduleSync();
    });

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") scheduleSync();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      closed = true;
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      source.close();
    };
  }, [enabled]);
}
