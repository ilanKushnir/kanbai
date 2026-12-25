"use client";

import * as React from "react";
import { parseBoardSort, type BoardSort } from "@/lib/board-sort";

// The sort choice is per viewer and per board, kept on this device.
const sortListeners = new Set<() => void>();
export function useBoardSort(boardId: string) {
  const key = `kanbai:board-sort:${boardId}`;
  const raw = React.useSyncExternalStore(
    (cb) => {
      sortListeners.add(cb);
      window.addEventListener("storage", cb);
      return () => {
        sortListeners.delete(cb);
        window.removeEventListener("storage", cb);
      };
    },
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const pref = React.useMemo(() => parseBoardSort(raw), [raw]);
  const save = React.useCallback(
    (next: BoardSort) => {
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
      for (const l of sortListeners) l();
    },
    [key],
  );
  return [pref, save] as const;
}
