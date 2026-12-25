"use client";

import * as React from "react";
import { applyTheme } from "@/components/theme-toggle";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Search, Plus, SunMoon, CornerDownLeft, Hash, ArrowRight, Loader2 } from "lucide-react";
import { useLayer } from "@/components/ui/layer";
import { tone } from "@/components/ui/badge";
import { priorityMeta } from "@/lib/display";
import { cn } from "@/lib/utils";
import type { NavBoard } from "@/components/app-shell";

type SearchResults = {
  boards: { id: string; name: string; slug: string; color: string }[];
  tickets: { id: string; title: string; priority: string; boardSlug: string; boardName: string; column: string }[];
  notes: { id: string; body: string; status: string }[];
};

type Item = {
  key: string;
  label: string;
  sub?: string;
  icon: React.ReactNode;
  onSelect: () => void;
};
type Group = { name: string; items: Item[] };

const Dot = ({ color }: { color: string }) => <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />;

/** Search and jump (⌘K or /). Mounted only while open, so every opening starts clean. */
export function CommandPalette({
  onClose,
  boards,
  pages,
  canCreateBoards,
}: {
  onClose: () => void;
  boards: NavBoard[];
  /** The app's tabs, as the navigation shows them to this user. */
  pages: { href: string; label: string; icon: React.ComponentType<{ className?: string }> }[];
  canCreateBoards: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  // The last answer, and the query it belongs to: older results stay up while
  // the next ones load.
  const [answer, setAnswer] = React.useState<{ q: string; results: SearchResults | null } | null>(null);
  const [picked, setPicked] = React.useState(0);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listId = React.useId();

  useLayer(panelRef, true, onClose, {
    // Focus the field only on desktop: on a phone it pops the keyboard over the list.
    initialFocus: () => (window.matchMedia("(min-width: 768px)").matches ? inputRef.current : panelRef.current),
  });

  const q = query.trim();
  React.useEffect(() => {
    if (!q) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error();
        const results: SearchResults = await res.json();
        setAnswer({ q, results });
        setPicked(0); // the order changed: back to the top
      } catch {
        if (!ctrl.signal.aborted) setAnswer({ q, results: null });
      }
    }, 180);
    return () => {
      ctrl.abort();
      clearTimeout(t);
    };
  }, [q]);

  const go = (href: string) => () => {
    router.push(href);
    onClose();
  };
  const boardItem = (b: NavBoard): Item => ({ key: `b-${b.id}`, label: b.name, icon: <Dot color={tone(b.color).dot} />, onSelect: go(`/boards/${b.slug}`) });
  const matches = (i: Item) => i.label.toLowerCase().includes(q.toLowerCase());

  const actions: Item[] = [
    { key: "a-note", label: "New task", icon: <Plus className="h-4 w-4" />, onSelect: go("/today?compose=1") },
    ...(canCreateBoards ? [{ key: "a-board", label: "New board", icon: <Plus className="h-4 w-4" />, onSelect: go("/boards?new=1") }] : []),
    {
      key: "a-theme",
      label: "Switch between light and dark",
      icon: <SunMoon className="h-4 w-4" />,
      onSelect: () => {
        applyTheme(!document.documentElement.classList.contains("dark"));
        onClose();
      },
    },
  ];
  const nav: Item[] = pages.map((p) => ({ key: `n-${p.href}`, label: p.label, icon: <p.icon className="h-4 w-4" />, onSelect: go(p.href) }));
  const found = q ? answer?.results : null;

  const groups: Group[] = [
    { name: "Actions", items: actions.filter(matches) },
    { name: "Go to", items: nav.filter(matches) },
    { name: "Boards", items: (q ? (found?.boards ?? []) : boards).map(boardItem) },
    {
      name: "Tickets",
      items: (found?.tickets ?? []).map((t) => ({
        key: `t-${t.id}`,
        label: t.title,
        sub: t.column ? `${t.boardName} · ${t.column}` : t.boardName,
        icon: <Dot color={priorityMeta(t.priority).color} />,
        onSelect: go(`/boards/${t.boardSlug}?ticket=${t.id}`),
      })),
    },
    {
      name: "Notes",
      items: (found?.notes ?? []).map((n) => ({
        key: `o-${n.id}`,
        label: n.body.split("\n")[0],
        icon: <Hash className="h-4 w-4 text-fg-subtle" />,
        onSelect: go(`/today?focus=${n.id}`),
      })),
    },
  ].filter((g) => g.items.length > 0);
  const items = groups.flatMap((g) => g.items);
  const active = Math.min(picked, items.length - 1);

  const loading = q !== "" && answer?.q !== q;
  const failed = q !== "" && answer?.q === q && !answer.results;

  React.useEffect(() => {
    panelRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") setPicked(Math.min(active + 1, items.length - 1));
    else if (e.key === "ArrowUp") setPicked(Math.max(active - 1, 0));
    else if (e.key === "Enter") items[active]?.onSelect();
    else return;
    e.preventDefault();
  }

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-[12vh]">
      <div className="absolute inset-0 bg-black/40 dark:bg-black/60" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search and jump"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-surface shadow-lg outline-none"
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4">
          <Search className="h-4.5 w-4.5 shrink-0 text-fg-subtle" />
          <input
            ref={inputRef}
            dir="auto"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPicked(0);
            }}
            role="combobox"
            aria-label="Search boards, tickets and notes, or jump to a page"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            placeholder="Search or jump to…"
            className="h-12 w-full bg-transparent text-base outline-none placeholder:text-fg-subtle sm:text-[0.95rem]"
          />
          {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-fg-subtle" aria-hidden />}
          <kbd className="hidden shrink-0 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[0.625rem] text-fg-subtle sm:block">
            esc
          </kbd>
        </div>

        <div id={listId} role="listbox" aria-label="Results" aria-busy={loading} className="max-h-[56vh] overflow-y-auto p-1.5">
          {groups.map((group) => (
            <div key={group.name} role="group" aria-label={group.name} className="mb-1">
              <div aria-hidden className="px-2.5 pb-1 pt-2 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
                {group.name}
              </div>
              {group.items.map((item) => {
                const at = items.indexOf(item);
                const isActive = at === active;
                return (
                  <button
                    key={item.key}
                    id={`${listId}-${at}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    tabIndex={-1}
                    onMouseMove={() => setPicked(at)}
                    onClick={item.onSelect}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm cursor-pointer max-md:py-2.5",
                      isActive ? "bg-primary-soft text-primary-soft-fg" : "text-fg",
                    )}
                  >
                    <span className="grid h-5 w-5 shrink-0 place-items-center">{item.icon}</span>
                    <span dir="auto" className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.sub && <span dir="auto" className="max-w-[45%] shrink-0 truncate text-xs text-fg-subtle">{item.sub}</span>}
                    {isActive && !item.sub && <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-60" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p role="status" className={cn("px-4 text-center text-sm text-fg-subtle", (failed || (!items.length && !loading)) && "pb-8 pt-6")}>
          {failed ? "Search isn't answering. Check your connection and try again." : !items.length && !loading ? `Nothing matches “${q}”.` : ""}
        </p>

        <div className="hidden items-center gap-3 border-t border-border px-3 py-2 text-[0.6875rem] text-fg-subtle sm:flex">
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft className="h-3 w-3" /> open
          </span>
          <span>↑↓ move</span>
          <span className="ml-auto inline-flex items-center gap-1">
            <kbd className="rounded border border-border bg-surface-2 px-1 py-0.5">⌘K</kbd> from anywhere
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
