"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarPlus, ChevronLeft, ChevronRight, Redo2, Undo2 } from "lucide-react";
import { tone } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import * as sync from "@/lib/offline/sync-store";
import { dueFromDay, parseYmd, startOfDay, ymd } from "@/lib/notes-schedule";
import { dayTitle, firstLine, type TaskItem, type TodayBoard, type TodayNote, type TodayTicket } from "@/lib/today-model";
import {
  buildPlan,
  eventsByDay,
  monthWeeks,
  shiftAnchor,
  weekDays,
  type PlanColumn,
  type PlanEvent,
} from "@/lib/plan-model";
import { startOfWeek } from "@/lib/week-view";
import { cn } from "@/lib/utils";
import { LOCALE } from "@/lib/constants";
import { SwipePager, type PagerHandle } from "./swipe-pager";
import { DragGhost, usePlanDrag } from "./plan-drag";
import { useCompleteGuard } from "@/components/today/subtasks";
import { useNow } from "@/components/use-now";
import { useSyncRefresh } from "@/components/use-sync-refresh";
import type { SubtaskItem } from "@/lib/subtask-list";
import { type CellProps, DayList, DayPanel, ItemChip, MonthCell, StripCell, WeekColumn, WeekdayHeader } from "./plan-cells";
import { Tray } from "./plan-tray";
import { DropHint, PickBar } from "./pick-bar";

type Feed = { id: string; name: string; color: string };
type View = "month" | "week";
type Override = { day?: string | null; done?: boolean };
/** One undoable edit. */
type Change = { kind: "day"; item: TaskItem; from: string | null; to: string | null } | { kind: "done"; item: TaskItem; done: boolean; /** Ticked along with the task. */ ticked?: SubtaskItem[] };

/** Hovering a dragged item over an arrow turns the page after this long. */
const NAV_HOVER_MS = 550;

const isCompact = () => typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches;

/**
 * Plan: tasks and tickets on a calendar, a tray of what still needs a day, and
 * your external calendars for context.
 *
 * Giving something a day — two ways, on every screen:
 *   • drag it onto a day (touch: hold, then drag); back onto the tray clears it;
 *   • tap its calendar button, tap a day, confirm.
 * Every move can be undone (and redone) from above the calendar.
 *
 * Wide screens: calendar | the chosen day + the tray. Phones: the calendar
 * stays pinned at the top with the tray scrolling under it; tapping a day
 * opens it as a sheet. Writes go through the offline outbox, like Today.
 */
export function PlanView({
  tasks: serverTasks,
  tickets: serverTickets,
  boards,
  feeds,
  weekStartsOn,
  initialNow,
}: {
  tasks: TodayNote[];
  tickets: TodayTicket[];
  boards: TodayBoard[];
  feeds: Feed[];
  weekStartsOn: number;
  initialNow: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const now = useNow(initialNow);
  const todayYmd = ymd(startOfDay(now));

  const [view, setView] = React.useState<View>("month");
  const [anchor, setAnchor] = React.useState(() => startOfDay(now));
  const [selectedDay, setSelectedDay] = React.useState(todayYmd);
  // Past midnight, or a page saved yesterday: "today" moves on, and so does the selection resting on it.
  const [seenToday, setSeenToday] = React.useState(todayYmd);
  if (seenToday !== todayYmd) {
    setSeenToday(todayYmd);
    if (selectedDay === seenToday) {
      setSelectedDay(todayYmd);
      setAnchor(startOfDay(now));
    }
  }
  const [sheetDay, setSheetDay] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState<TaskItem | null>(null);
  const [pendingDay, setPendingDay] = React.useState<string | null>(null);
  const [trayTab, setTrayTab] = React.useState<"tasks" | "tickets">("tasks");
  const [boardFilter, setBoardFilter] = React.useState<string | null>(null);
  const [jump, setJump] = React.useState(0);
  const pager = React.useRef<PagerHandle>(null);
  /** The day to select once the pager lands (a tapped day of the next month, "Today"). */
  const selectOnShift = React.useRef<string | null>(null);

  // ── data: server rows + optimistic edits until the server agrees ─────────
  const [overrides, setOverrides] = React.useState<Record<string, Override>>({});
  const [seen, setSeen] = React.useState({ serverTasks, serverTickets });
  if (seen.serverTasks !== serverTasks || seen.serverTickets !== serverTickets) {
    setSeen({ serverTasks, serverTickets });
    // Keep only edits the fresh server rows don't reflect yet.
    const next: Record<string, Override> = {};
    for (const [id, o] of Object.entries(overrides)) {
      const n = serverTasks.find((x) => x.id === id);
      const t = serverTickets.find((x) => x.id === id);
      const day = n ? n.scheduledDay : t ? (t.dueDate ? ymd(new Date(t.dueDate)) : null) : undefined;
      const done = n ? n.doneOn != null : undefined;
      if ((o.day !== undefined && o.day !== day) || (o.done !== undefined && o.done !== done)) next[id] = o;
    }
    setOverrides(next);
  }
  const tasks = React.useMemo(
    () =>
      serverTasks.map((n) => {
        const o = overrides[n.id];
        if (!o) return n;
        return {
          ...n,
          ...(o.day !== undefined ? { scheduledDay: o.day } : {}),
          ...(o.done !== undefined ? { doneOn: o.done ? n.doneOn ?? todayYmd : null } : {}),
        };
      }),
    [serverTasks, overrides, todayYmd],
  );
  const tickets = React.useMemo(
    () =>
      serverTickets.map((t) => {
        const o = overrides[t.id];
        return o?.day !== undefined ? { ...t, dueDate: dueFromDay(o.day) } : t;
      }),
    [serverTickets, overrides],
  );
  const columns = React.useMemo(() => {
    const m = new Map<string, PlanColumn>();
    for (const b of boards) for (const c of b.columns) m.set(c.id, c);
    return m;
  }, [boards]);
  const plan = React.useMemo(() => buildPlan({ tasks, tickets, columns, now }), [tasks, tickets, columns, now]);

  // A refused edit goes back to what the server has.
  useSyncRefresh({
    onFocus: true,
    onRejected: (op) => {
      if (!("id" in op)) return;
      setOverrides((o) => {
        const next = { ...o };
        delete next[op.id];
        return next;
      });
    },
  });

  // ── writes + history ───────────────────────────────────────────────────────
  const [history, setHistory] = React.useState<{ past: Change[]; future: Change[] }>({ past: [], future: [] });

  function writeDay(item: TaskItem, day: string | null) {
    setOverrides((o) => ({ ...o, [item.id]: { ...o[item.id], day } }));
    if (item.kind === "note") {
      sync.enqueue({ kind: "note.patch", id: item.id, body: { scheduledDay: day }, optimistic: { scheduledDay: day } });
    } else {
      const dueDate = dueFromDay(day);
      sync.enqueue({ kind: "ticket.patch", id: item.id, body: { dueDate }, optimistic: { dueDate } });
    }
  }

  function writeDone(item: TaskItem, done: boolean) {
    setOverrides((o) => ({ ...o, [item.id]: { ...o[item.id], done } }));
    const doneOn = done ? todayYmd : null;
    sync.enqueue({ kind: "note.patch", id: item.id, body: { doneOn }, optimistic: { doneOn } });
  }

  /** Show where a change put things: the day it landed on is selected and in view. */
  function reveal(day: string | null) {
    if (!day) return;
    setSelectedDay(day);
    const d = parseYmd(day);
    const visible = view === "month" ? d.getMonth() === anchor.getMonth() && d.getFullYear() === anchor.getFullYear() : week.some((w) => ymd(w) === day);
    if (!visible) {
      setAnchor(d);
      setJump((j) => j + 1);
    }
  }

  function apply(c: Change, dir: "do" | "undo") {
    if (c.kind === "day") {
      const day = dir === "do" ? c.to : c.from;
      writeDay(c.item, day);
      return day;
    }
    writeDone(c.item, dir === "do" ? c.done : !c.done);
    if (c.ticked) {
      const subtasks = c.ticked.map((s) => (dir === "do" ? { ...s, completed: true } : s));
      sync.enqueue({ kind: "note.patch", id: c.item.id, body: { subtasks }, optimistic: { subtasks } });
    }
    return null;
  }

  // The ref is the truth (handlers from older renders, like a toast's Undo, read it); state re-renders.
  const historyRef = React.useRef(history);
  function commitHistory(h: { past: Change[]; future: Change[] }) {
    historyRef.current = h;
    setHistory(h);
  }

  function record(c: Change, message?: { title: string; description?: string }) {
    apply(c, "do");
    commitHistory({ past: [...historyRef.current.past.slice(-49), c], future: [] });
    if (message) toast({ ...message, variant: "success", actionLabel: "Undo", duration: 5000, onAction: undo });
  }

  function undo() {
    const h = historyRef.current;
    const c = h.past[h.past.length - 1];
    if (!c) return;
    commitHistory({ past: h.past.slice(0, -1), future: [c, ...h.future] });
    reveal(apply(c, "undo"));
    toast({ title: "Undone", description: describe(c, "undo", todayYmd) });
  }

  function redo() {
    const h = historyRef.current;
    const c = h.future[0];
    if (!c) return;
    commitHistory({ past: [...h.past, c], future: h.future.slice(1) });
    reveal(apply(c, "do"));
    toast({ title: "Redone", description: describe(c, "do", todayYmd) });
  }

  function setDay(item: TaskItem, day: string | null) {
    const from = item.kind === "note" ? item.note.scheduledDay : item.day;
    if (from === day) return;
    record({ kind: "day", item, from, to: day }, { title: day ? `Planned for ${dayTitle(day, todayYmd)}` : "Date cleared", description: firstLine(item.title).slice(0, 80) });
    reveal(day);
  }

  const guard = useCompleteGuard();

  async function toggleDone(item: TaskItem) {
    if (item.kind !== "note") return;
    if (!item.done) {
      const choice = await guard.confirm(item.title, item.note.subtasks);
      if (!choice) return;
      if (choice === "all") return record({ kind: "done", item, done: true, ticked: item.note.subtasks ?? [] });
    }
    record({ kind: "done", item, done: !item.done });
  }

  // ⌘Z / ⇧⌘Z (Ctrl on Windows/Linux) — outside text fields.
  const undoRef = React.useRef({ undo, redo });
  React.useEffect(() => {
    undoRef.current = { undo, redo };
  });
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" && e.key.toLowerCase() !== "y") return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable=true], [role=dialog]")) return;
      e.preventDefault();
      if (e.key.toLowerCase() === "y" || e.shiftKey) undoRef.current.redo();
      else undoRef.current.undo();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function openTicket(id: string) {
    router.push(`/plan?ticket=${id}`, { scroll: false });
  }

  // ── choose-a-day: pick an item, tap a day, confirm ─────────────────────────
  function startPick(item: TaskItem) {
    setSheetDay(null);
    setPendingDay(null);
    setPicked((p) => (p?.id === item.id ? null : item));
  }
  function endPick() {
    setPicked(null);
    setPendingDay(null);
  }
  function confirmPick() {
    if (picked && pendingDay) setDay(picked, pendingDay);
    endPick();
  }
  React.useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("[aria-modal=true], [role=menu]")) return;
      endPick();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [picked]);

  // ── drag & drop ────────────────────────────────────────────────────────────
  const drag = usePlanDrag(endPick, (item, target) => {
    if (target === "tray") {
      if (item.day) setDay(item, null);
    } else if (target.startsWith("day:")) {
      setDay(item, target.slice(4));
    }
  });
  const dragging = drag.active?.item ?? null;
  const over = drag.active?.over ?? null;
  // Held over an arrow, the calendar turns — and keeps turning while you wait.
  React.useEffect(() => {
    if (!over?.startsWith("nav:")) return;
    const dir = Number(over.slice(4)) as -1 | 1;
    const id = setInterval(() => pager.current?.go(dir), NAV_HOVER_MS + 350);
    const first = setTimeout(() => pager.current?.go(dir), NAV_HOVER_MS);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [over]);

  // ── calendar geometry + events ─────────────────────────────────────────────
  const weeks = React.useMemo(() => monthWeeks(anchor, weekStartsOn), [anchor, weekStartsOn]);
  const week = React.useMemo(() => weekDays(anchor, weekStartsOn), [anchor, weekStartsOn]);
  // Fetch the neighbours too, so a swipe slides in a calendar that's already filled.
  const [from, to] = React.useMemo(() => {
    if (view === "month") {
      const prev = monthWeeks(shiftAnchor(anchor, "month", -1), weekStartsOn);
      const next = monthWeeks(shiftAnchor(anchor, "month", 1), weekStartsOn);
      return [ymd(prev[0][0]), ymd(next[next.length - 1][6])];
    }
    return [ymd(weekDays(shiftAnchor(anchor, "week", -1), weekStartsOn)[0]), ymd(weekDays(shiftAnchor(anchor, "week", 1), weekStartsOn)[6])];
  }, [view, anchor, weekStartsOn]);
  const { events, errors } = useCalendarEvents(feeds.length > 0, from, to);
  const evByDay = React.useMemo(() => eventsByDay(events), [events]);
  const feedColor = React.useMemo(() => new Map(feeds.map((f) => [f.id, f.color])), [feeds]);

  const rangeLabel =
    view === "month"
      ? anchor.toLocaleDateString(LOCALE, { month: "long", year: "numeric" })
      : weekRange(week[0], week[6], now);
  const periodsFromNow =
    view === "month"
      ? (now.getFullYear() - anchor.getFullYear()) * 12 + now.getMonth() - anchor.getMonth()
      : Math.round((startOfWeek(now, weekStartsOn).getTime() - startOfWeek(anchor, weekStartsOn).getTime()) / (7 * 86_400_000));

  function onShift(dir: -1 | 1) {
    const next = shiftAnchor(anchor, view, dir);
    setAnchor(next);
    const want = selectOnShift.current;
    selectOnShift.current = null;
    const days = view === "month" ? null : weekDays(next, weekStartsOn).map(ymd);
    const inPeriod = (d: string) => (days ? days.includes(d) : parseYmd(d).getMonth() === next.getMonth() && parseYmd(d).getFullYear() === next.getFullYear());
    setSelectedDay(want ?? (inPeriod(todayYmd) ? todayYmd : days ? days[0] : ymd(next)));
  }

  function goToday() {
    if (periodsFromNow === 0) return setSelectedDay(todayYmd);
    if (Math.abs(periodsFromNow) === 1) {
      selectOnShift.current = todayYmd;
      pager.current?.go(periodsFromNow as -1 | 1);
      return;
    }
    setAnchor(startOfDay(now));
    setSelectedDay(todayYmd);
    setJump((j) => j + 1);
  }

  function switchView(v: View) {
    if (v === view) return;
    setView(v);
    setAnchor(parseYmd(selectedDay));
  }

  function dayTapped(day: string) {
    if (picked) {
      setPendingDay(day);
      return;
    }
    setSelectedDay(day);
    const d = parseYmd(day);
    if (view === "month" && (d.getMonth() !== anchor.getMonth() || d.getFullYear() !== anchor.getFullYear())) {
      selectOnShift.current = day;
      pager.current?.go(day < ymd(anchor) ? -1 : 1);
    }
    if (isCompact()) setSheetDay(day);
  }

  const cellProps = (day: string, preview: boolean): CellProps => ({
    day,
    todayYmd,
    items: plan.itemsByDay.get(day) ?? [],
    events: evByDay.get(day) ?? [],
    feedColor,
    preview,
    selected: day === selectedDay,
    target: day === pendingDay,
    over: over === `day:${day}`,
    drag,
    onTap: () => dayTapped(day),
    onToggle: toggleDone,
    onOpenTicket: openTicket,
  });

  const armed = !!picked || !!dragging;
  const renderPage = (o: -1 | 0 | 1) => {
    const preview = o !== 0;
    let page: React.ReactNode;
    if (view === "month") {
      const a = preview ? shiftAnchor(anchor, "month", o) : anchor;
      const ws = preview ? monthWeeks(a, weekStartsOn) : weeks;
      page = (
        <div className={cn("rounded-2xl border border-border bg-surface transition-shadow max-lg:p-1 lg:overflow-hidden", armed && !preview && "border-primary/50 ring-2 ring-primary/25")}>
          {ws.map((w, i) => (
            <div key={i} className={cn("grid grid-cols-7", i > 0 && "lg:border-t lg:border-border")}>
              {w.map((d, j) => (
                <MonthCell key={ymd(d)} {...cellProps(ymd(d), preview)} inMonth={d.getMonth() === a.getMonth()} edge={j === 0} />
              ))}
            </div>
          ))}
        </div>
      );
    } else {
      const days = preview ? weekDays(shiftAnchor(anchor, "week", o), weekStartsOn) : week;
      page = (
        <>
          <div className={cn("grid grid-cols-7 gap-0.5 rounded-2xl border border-border bg-surface p-1 lg:hidden", armed && !preview && "border-primary/50 ring-2 ring-primary/25")}>
            {days.map((d) => (
              <StripCell key={ymd(d)} {...cellProps(ymd(d), preview)} />
            ))}
          </div>
          <div className="hidden lg:block">
            <WeekdayHeader days={days} withDates todayYmd={todayYmd} selectedDay={selectedDay} onPick={preview ? undefined : dayTapped} />
            <div className={cn("grid grid-cols-7 overflow-hidden rounded-2xl border border-border bg-surface", armed && !preview && "border-primary/50 ring-2 ring-primary/25")}>
              {days.map((d, j) => (
                <WeekColumn key={ymd(d)} {...cellProps(ymd(d), preview)} edge={j === 0} />
              ))}
            </div>
          </div>
        </>
      );
    }
    return preview ? page : <div key={`${view}:${jump}`} className={jump ? "animate-fade-in" : undefined}>{page}</div>;
  };

  const trayCounts = {
    tasks: plan.tray.tasks.overdue.length + plan.tray.tasks.undated.length,
    tickets: plan.tray.tickets.overdue.length + plan.tray.tickets.undated.length,
  };
  const lastChange = history.past[history.past.length - 1];
  const nextChange = history.future[0];

  return (
    <>
      <div className="mx-auto w-full max-w-[96rem] px-4 pt-3 pb-32 md:px-8 lg:pt-8">
        {/* Title + view */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-semibold tracking-tight lg:text-3xl">Plan</h1>
            <p className="mt-0.5 hidden text-sm text-fg-muted lg:block">Give every task a day: drag it onto the calendar, or use its calendar button.</p>
          </div>
          <div role="group" aria-label="Calendar view" className="flex shrink-0 rounded-xl bg-surface-2 p-0.5 text-sm">
            {(["month", "week"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => switchView(v)}
                className={cn("rounded-lg px-3 py-1 capitalize transition-colors cursor-pointer", view === v ? "bg-surface text-fg shadow-sm" : "text-fg-subtle hover:text-fg")}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2 grid min-w-0 grid-cols-1 gap-4 lg:mt-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-6">
          {/* Calendar — pinned on phones so the tray scrolls under it */}
          <section className="sticky top-0 z-20 -mx-4 min-w-0 bg-bg/95 px-4 pt-2 pb-3 backdrop-blur-md max-lg:border-b max-lg:border-border/70 md:-mx-8 md:px-8 lg:static lg:mx-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
            <div className="flex items-center gap-2">
              <span key={rangeLabel} className="min-w-0 flex-1 truncate font-display text-lg font-medium animate-fade-in lg:text-xl">
                {view === "month" && <span className="sm:hidden">{anchor.toLocaleDateString(LOCALE, { month: "short", year: "numeric" })}</span>}
                <span className={view === "month" ? "max-sm:hidden" : undefined}>{rangeLabel}</span>
              </span>
              <div className="flex items-center rounded-xl border border-border bg-surface">
                <IconButton onClick={undo} disabled={!lastChange} label={lastChange ? `Undo: ${describe(lastChange, "undo", todayYmd)}` : "Nothing to undo"} className="rounded-l-xl">
                  <Undo2 className="h-4 w-4" />
                </IconButton>
                <IconButton onClick={redo} disabled={!nextChange} label={nextChange ? `Redo: ${describe(nextChange, "do", todayYmd)}` : "Nothing to redo"} className="rounded-r-xl border-l border-border">
                  <Redo2 className="h-4 w-4" />
                </IconButton>
              </div>
              <div className="flex items-center rounded-xl border border-border bg-surface">
                <IconButton onClick={() => pager.current?.go(-1)} label={`Previous ${view}`} className="rounded-l-xl" drop="nav:-1" over={over === "nav:-1"}>
                  <ChevronLeft className="h-4 w-4" />
                </IconButton>
                <button
                  onClick={goToday}
                  disabled={periodsFromNow === 0 && selectedDay === todayYmd}
                  className="h-8 border-x border-border px-2.5 text-sm max-md:h-10 text-fg-muted hover:bg-surface-2 hover:text-fg disabled:opacity-50 cursor-pointer disabled:cursor-default"
                >
                  Today
                </button>
                <IconButton onClick={() => pager.current?.go(1)} label={`Next ${view}`} className="rounded-r-xl" drop="nav:1" over={over === "nav:1"}>
                  <ChevronRight className="h-4 w-4" />
                </IconButton>
              </div>
            </div>

            {(feeds.length > 0 || errors.length > 0) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-subtle">
                {feeds.map((f) => (
                  <span key={f.id} className="hidden items-center gap-1.5 lg:inline-flex">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tone(f.color).dot }} />
                    <span dir="auto">{f.name}</span>
                  </span>
                ))}
                {errors.map((e) => (
                  <span key={e.feedId} className="inline-flex items-center gap-1 text-danger" title={e.message}>
                    <AlertTriangle className="h-3.5 w-3.5" /> {e.name}: {e.message}
                  </span>
                ))}
              </div>
            )}

            <div className="mt-2.5">
              {view === "month" && <WeekdayHeader days={weeks[0]} />}
              <SwipePager ref={pager} render={renderPage} onShift={onShift} disabled={!!dragging} />
            </div>
            {feeds.length === 0 && (
              <Link href="/settings#calendars" className="mt-3 hidden items-center gap-1.5 text-xs text-fg-subtle hover:text-fg lg:inline-flex">
                <CalendarPlus className="h-3.5 w-3.5" /> Show your Google Calendar here
              </Link>
            )}
          </section>

          {/* Wide: the chosen day above the tray */}
          <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4 lg:h-[calc(100dvh-2rem)]">
            <DayPanel
              {...cellProps(selectedDay, false)}
              selected={false}
              onPick={startPick}
              pickedId={picked?.id ?? null}
            />
            <Tray
              tab={trayTab}
              onTab={setTrayTab}
              counts={trayCounts}
              plan={plan}
              boards={boards}
              columns={columns}
              boardFilter={boardFilter}
              onBoardFilter={setBoardFilter}
              pickedId={picked?.id ?? null}
              onPick={startPick}
              onOpenTicket={openTicket}
              drag={drag}
              dimmed={!!picked}
            />
          </div>
        </div>
      </div>

      {/* Phones: a day opens as a sheet */}
      <Modal open={sheetDay != null} onClose={() => setSheetDay(null)} title={sheetDay ? dayTitle(sheetDay, todayYmd) : ""} size="md">
        {sheetDay && <DayList {...cellProps(sheetDay, false)} onPick={startPick} pickedId={null} draggable={false} />}
      </Modal>
      {guard.dialog}

      {picked && (
        <PickBar
          item={picked}
          day={pendingDay}
          todayYmd={todayYmd}
          counts={pendingDay ? { items: (plan.itemsByDay.get(pendingDay) ?? []).filter((i) => i.id !== picked.id).length, events: (evByDay.get(pendingDay) ?? []).length } : null}
          onConfirm={confirmPick}
          onBack={() => setPendingDay(null)}
          onClear={
            picked.day
              ? () => {
                  setDay(picked, null);
                  endPick();
                }
              : undefined
          }
          onClose={endPick}
        />
      )}

      <DragGhost active={drag.active} attach={drag.attachGhost}>
        {dragging && (
          <>
            <DropHint over={over} item={dragging} todayYmd={todayYmd} />
            <ItemChip item={dragging} roomy overlay />
          </>
        )}
      </DragGhost>
    </>
  );
}

/** "Oct 18 – 24", "Oct 25 – Nov 1"; the year only when it isn't this one. */
function weekRange(a: Date, b: Date, now: Date) {
  const year = a.getFullYear() !== now.getFullYear() || b.getFullYear() !== now.getFullYear() ? `, ${b.getFullYear()}` : "";
  const start = a.toLocaleDateString(LOCALE, { month: "short", day: "numeric" });
  const end = a.getMonth() === b.getMonth() ? String(b.getDate()) : b.toLocaleDateString(LOCALE, { month: "short", day: "numeric" });
  return `${start} – ${end}${year}`;
}

function describe(c: Change, dir: "do" | "undo", todayYmd: string) {
  const title = `“${firstLine(c.item.title).slice(0, 40)}”`;
  if (c.kind === "done") return `${title} ${(dir === "do") === c.done ? "done" : "not done"}`;
  const day = dir === "do" ? c.to : c.from;
  return day ? `${title} → ${dayTitle(day, todayYmd)}` : `${title} → no date`;
}

function IconButton({
  onClick,
  disabled,
  label,
  className,
  drop,
  over,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  label: string;
  className?: string;
  drop?: string;
  over?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      data-drop={drop}
      aria-label={label}
      title={label}
      className={cn(
        "grid h-8 w-8 place-items-center text-fg-muted transition-colors max-md:h-10 max-md:w-10 hover:bg-surface-2 hover:text-fg disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default",
        over && "bg-primary text-primary-fg hover:bg-primary hover:text-primary-fg",
        className,
      )}
    >
      {children}
    </button>
  );
}

// ── events ────────────────────────────────────────────────────────────────────

function useCalendarEvents(enabled: boolean, from: string, to: string) {
  const [state, setState] = React.useState<{ events: PlanEvent[]; errors: { feedId: string; name: string; message: string }[] }>({ events: [], errors: [] });
  React.useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    fetch(`/api/calendar/events?from=${from}&to=${to}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => setState({ events: d.events ?? [], errors: d.errors ?? [] }))
      .catch(() => {
        if (!ctrl.signal.aborted) setState((s) => ({ ...s, errors: [{ feedId: "", name: "Calendars", message: "couldn't load the events" }] }));
      });
    return () => ctrl.abort();
  }, [enabled, from, to]);
  // The last range's events stay on screen while the next one loads.
  return state;
}
