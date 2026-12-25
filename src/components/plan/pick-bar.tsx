"use client";

import { CalendarPlus, Check, X } from "lucide-react";
import { type TaskItem, dayTitle, firstLine } from "@/lib/today-model";
import { cn } from "@/lib/utils";

/** Above the dragged item: where it will land. */
export function DropHint({ over, item, todayYmd }: { over: string | null; item: TaskItem; todayYmd: string }) {
  let text: string;
  let live = true;
  if (over?.startsWith("day:")) text = `→ ${dayTitle(over.slice(4), todayYmd)}`;
  else if (over === "tray") text = item.day ? "Clear the date" : "Stays unplanned";
  else if (over?.startsWith("nav:")) text = over === "nav:1" ? "Next →" : "← Previous";
  else {
    text = "Drop on a day";
    live = false;
  }
  return (
    <div className="mb-1.5 flex">
      <span className={cn("rounded-full px-2.5 py-0.5 text-[0.6875rem] font-medium shadow-md", live ? "bg-primary text-primary-fg" : "border border-border bg-surface text-fg-muted")}>{text}</span>
    </div>
  );
}

// ── choose a day ──────────────────────────────────────────────────────────────

export function PickBar({
  item,
  day,
  todayYmd,
  counts,
  onConfirm,
  onBack,
  onClear,
  onClose,
}: {
  item: TaskItem;
  day: string | null;
  todayYmd: string;
  counts: { items: number; events: number } | null;
  onConfirm: () => void;
  onBack: () => void;
  onClear?: () => void;
  onClose: () => void;
}) {
  const title = firstLine(item.title).slice(0, 60);
  const already = counts ? [counts.items && `${counts.items} ${counts.items === 1 ? "item" : "items"}`, counts.events && `${counts.events} ${counts.events === 1 ? "event" : "events"}`].filter(Boolean).join(" · ") : "";
  const same = day != null && day === item.day;
  return (
    <div className="fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3 md:bottom-6">
      <div role="region" aria-label="Choose a day" className="w-full max-w-md rounded-2xl border border-border-strong bg-surface p-3 shadow-2xl animate-slide-up-fade">
        <div className="flex items-start gap-3">
          <span className={cn("mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl", day ? "bg-primary text-primary-fg" : "bg-surface-2 text-fg kb-pick-armed")}>
            <CalendarPlus className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium" dir="auto">
              {title}
            </p>
            <p role="status" className="mt-0.5 text-xs text-fg-muted">
              {day ? (
                <>
                  Plan it for <span className="font-medium text-fg">{dayTitle(day, todayYmd)}</span>?{already && <span className="text-fg-subtle"> · already {already}</span>}
                </>
              ) : (
                <>Tap a day on the calendar{item.day ? ` (now ${dayTitle(item.day, todayYmd)})` : ""}.</>
              )}
            </p>
          </div>
          <button onClick={onClose} type="button" className="-mt-1 -mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg cursor-pointer" aria-label="Cancel">
            <X className="h-4 w-4" />
          </button>
        </div>
        {(day || onClear) && (
          <div className="mt-2.5 flex justify-end gap-2">
            {day ? (
              <>
                <button onClick={onBack} className="h-9 rounded-xl px-3.5 text-sm text-fg-muted hover:bg-surface-2 hover:text-fg cursor-pointer">
                  Another day
                </button>
                <button
                  onClick={same ? onClose : onConfirm}
                  autoFocus
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-primary-fg hover:bg-primary-hover cursor-pointer"
                >
                  <Check className="h-4 w-4" /> {same ? "Keep it there" : "Plan it"}
                </button>
              </>
            ) : (
              onClear && (
                <button onClick={onClear} className="h-9 rounded-xl px-3.5 text-sm text-fg-muted hover:bg-surface-2 hover:text-fg cursor-pointer">
                  Remove the date
                </button>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}
