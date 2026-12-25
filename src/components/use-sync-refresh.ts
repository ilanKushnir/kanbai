"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import * as sync from "@/lib/offline/sync-store";
import type { TodayOp } from "@/lib/offline/today-sync";

/**
 * Pull fresh server state once queued edits land, when the network returns to
 * a stale page, and after a refused edit. Never while offline: a failed RSC
 * fetch makes Next fall back to a full page load.
 */
export function useSyncRefresh({ onRejected, onFocus = false }: { onRejected?: (op: TodayOp) => void; /** Also when the window regains focus. */ onFocus?: boolean } = {}) {
  const router = useRouter();
  const rejected = React.useEffectEvent((op: TodayOp) => onRejected?.(op));
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(t);
      t = setTimeout(() => sync.getSnapshot().status.online && router.refresh(), 400);
    };
    const off = sync.onSyncEvent((e) => {
      if (e.type === "rejected") rejected(e.op);
      soon();
    });
    if (onFocus) window.addEventListener("focus", soon);
    return () => {
      off();
      window.removeEventListener("focus", soon);
      clearTimeout(t);
    };
  }, [router, onFocus]);
}
