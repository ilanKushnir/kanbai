"use client";

import * as React from "react";
import { useMounted } from "@/components/ui/layer";
import { addDays, startOfDay } from "@/lib/notes-schedule";

/** The server's clock until mounted, so both renders agree; then this device's, which moves on at midnight and when the app comes back into view. */
export function useNow(initialNow: string): Date {
  const [clock, setClock] = React.useState(() => new Date());
  const serverNow = React.useMemo(() => new Date(initialNow), [initialNow]);
  React.useEffect(() => {
    const tick = () => setClock(new Date());
    const t = setTimeout(tick, addDays(startOfDay(new Date()), 1).getTime() - Date.now() + 500);
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [clock]);
  return useMounted() ? clock : serverNow;
}
