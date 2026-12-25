"use client";

import * as React from "react";
import { Search, SlidersHorizontal, X, Check, Flag, Tag, User, ArrowUpDown } from "lucide-react";
import { Menu } from "@/components/ui/menu";
import { cn } from "@/lib/utils";
import { tone } from "@/components/ui/badge";
import { PRIORITIES, PRIORITY_META } from "@/lib/constants";
import { SORT_OPTIONS, type BoardSort, type SortKey } from "@/lib/board-sort";
import type { Filters } from "./board-model";

export function Toolbar({
  filters,
  setFilters,
  activeFilterCount,
  labels,
  switcher,
  sortPref,
  onSortAll,
}: {
  filters: Filters;
  setFilters: React.Dispatch<React.SetStateAction<Filters>>;
  activeFilterCount: number;
  labels: { id: string; name: string; color: string }[];
  switcher?: React.ReactNode;
  sortPref: BoardSort;
  onSortAll: (key: SortKey | undefined) => void;
}) {
  // The field answers at once; the board follows when it can.
  const [q, setQ] = React.useState(filters.q);
  function search(text: string) {
    setQ(text);
    React.startTransition(() => setFilters((f) => ({ ...f, q: text })));
  }

  function toggleSet(key: "priorities" | "labelIds", value: string) {
    setFilters((f) => {
      const next = new Set(f[key]);
      if (!next.delete(value)) next.add(value);
      return { ...f, [key]: next };
    });
  }

  return (
    <div className="flex items-center gap-2 px-4 pb-3 md:px-6 lg:px-8">
      {switcher}
      <div className="relative min-w-0 max-sm:flex-1">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
        <input
          dir="auto"
          value={q}
          onChange={(e) => search(e.target.value)}
          placeholder="Filter cards…"
          aria-label="Filter cards by text"
          className="h-9 w-full rounded-lg border border-border bg-surface pl-8 pr-3 text-sm outline-none transition-[width,border-color] duration-150 focus:border-primary focus:ring-2 focus:ring-primary/20 sm:w-44 sm:focus:w-60"
        />
      </div>

      <Menu
        kind="dialog"
        label="Filter cards"
        trigger={
          <button
            type="button"
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors cursor-pointer",
              activeFilterCount ? "border-primary bg-primary-soft text-primary-soft-fg" : "border-border hover:bg-surface-2",
            )}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Filter
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-[0.625rem] font-semibold text-primary-fg">
                {activeFilterCount}
              </span>
            )}
          </button>
        }
        contentClassName="w-60"
      >
        {() => (
          <div className="p-1">
            <div className="px-2 pb-1 pt-1.5 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
              <Flag className="mr-1 inline h-3 w-3" /> Priority
            </div>
            {PRIORITIES.filter((p) => p !== "none").map((p) => (
              <CheckRow key={p} on={filters.priorities.has(p)} onClick={() => toggleSet("priorities", p)}>
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: PRIORITY_META[p].color }} />
                {PRIORITY_META[p].label}
              </CheckRow>
            ))}
            {labels.length > 0 && (
              <>
                <div className="px-2 pb-1 pt-2 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
                  <Tag className="mr-1 inline h-3 w-3" /> Labels
                </div>
                {labels.map((l) => (
                  <CheckRow key={l.id} on={filters.labelIds.has(l.id)} onClick={() => toggleSet("labelIds", l.id)}>
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tone(l.color).dot }} />
                    <span dir="auto" className="min-w-0 truncate">{l.name}</span>
                  </CheckRow>
                ))}
              </>
            )}
            <div className="px-2 pb-1 pt-2 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
              <User className="mr-1 inline h-3 w-3" /> Assignee
            </div>
            {(["any", "me", "agents", "unassigned"] as const).map((a) => (
              <CheckRow key={a} on={filters.assignee === a} radio onClick={() => setFilters((f) => ({ ...f, assignee: a }))}>
                <span className="capitalize">{a === "any" ? "Anyone" : a}</span>
              </CheckRow>
            ))}
          </div>
        )}
      </Menu>

      <Menu
        trigger={
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-surface-2 cursor-pointer"
            title="Sort every column"
            aria-label={`Sort every column, now by ${SORT_OPTIONS.find((o) => o.key === (sortPref.all ?? "due"))?.label.toLowerCase()}`}
          >
            <ArrowUpDown className="h-4 w-4" />
            <span className="hidden sm:inline">{SORT_OPTIONS.find((o) => o.key === (sortPref.all ?? "due"))?.short}</span>
            {Object.keys(sortPref.cols).length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-fg-subtle" title="Some columns have their own order" />}
          </button>
        }
        contentClassName="w-64"
      >
        {(close) => (
          <SortOptions
            title="Sort all columns"
            current={sortPref.all ?? "due"}
            note={Object.keys(sortPref.cols).length ? "Resets columns with their own order." : "Done columns stay by completion under Due date."}
            onPick={(key) => {
              onSortAll(key === "due" ? undefined : key);
              close();
            }}
          />
        )}
      </Menu>

      {activeFilterCount > 0 && (
        <button
          onClick={() => {
            setQ("");
            setFilters({ q: "", priorities: new Set(), labelIds: new Set(), assignee: "any" });
          }}
          className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-sm text-fg-muted hover:bg-surface-2 hover:text-fg cursor-pointer"
        >
          <X className="h-3.5 w-3.5" /> Clear
        </button>
      )}
    </div>
  );
}

/** The list of orders, current one ticked, each with a one-line hint. */
export function SortOptions({
  title,
  current,
  note,
  hideCompleted,
  onPick,
  footer,
}: {
  title: string;
  current: SortKey;
  note?: string;
  hideCompleted?: boolean;
  onPick: (key: SortKey) => void;
  footer?: React.ReactNode;
}) {
  return (
    <div className="p-1">
      <div className="px-2 pb-1 pt-1.5 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">{title}</div>
      {SORT_OPTIONS.filter((o) => !(hideCompleted && o.key === "completed")).map((o) => (
        <button
          key={o.key}
          type="button"
          role="menuitemradio"
          aria-checked={current === o.key}
          onClick={() => onPick(o.key)}
          className={cn("flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2 cursor-pointer", current === o.key && "bg-surface-2")}
        >
          <span className="grid h-5 w-4 shrink-0 place-items-center">{current === o.key && <Check className="h-3.5 w-3.5" />}</span>
          <span className="min-w-0">
            <span className="block text-sm">{o.label}</span>
            <span className="block text-xs text-fg-subtle">{o.hint}</span>
          </span>
        </button>
      ))}
      {note && <p className="px-2 pb-1 pt-1.5 text-[0.6875rem] text-fg-subtle">{note}</p>}
      {footer}
    </div>
  );
}

function CheckRow({
  children,
  on,
  onClick,
  radio,
}: {
  children: React.ReactNode;
  on: boolean;
  onClick: () => void;
  radio?: boolean;
}) {
  return (
    <button
      type="button"
      role={radio ? "radio" : "checkbox"}
      aria-checked={on}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2 cursor-pointer max-md:py-2.5"
    >
      <span
        className={cn(
          "grid h-4 w-4 shrink-0 place-items-center border",
          radio ? "rounded-full" : "rounded",
          on ? "border-primary bg-primary text-primary-fg" : "border-border-strong",
        )}
      >
        {on && <Check className="h-3 w-3" />}
      </span>
      {children}
    </button>
  );
}
