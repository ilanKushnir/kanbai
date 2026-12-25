"use client";

import * as React from "react";
import { CalendarClock, Check } from "lucide-react";
import { tone } from "@/components/ui/badge";
import { parseYmd, ymd } from "@/lib/notes-schedule";
import { textDirection } from "@/lib/text-direction";
import { dayLabel, type TaskItem, firstLine } from "@/lib/today-model";
import { eventTime, type PlanEvent } from "@/lib/plan-model";
import { cn } from "@/lib/utils";
import { LOCALE } from "@/lib/constants";
import { type PlanDrag } from "./plan-drag";
import { SubtaskList, SubtaskToggle } from "@/components/today/subtasks";
import { enqueueSubtaskEdit, itemSubtasks } from "@/lib/offline/subtask-edits";

// ── calendar pieces ───────────────────────────────────────────────────────────

/** Entries shown in a desktop month cell before "+n more". */
const MONTH_CELL_LIMIT = 3;

export type CellProps = {
  day: string;
  todayYmd: string;
  items: TaskItem[];
  events: PlanEvent[];
  feedColor: Map<string, string>;
  /** A neighbouring page in the pager: a picture, not a target. */
  preview: boolean;
  selected: boolean;
  /** The day a picked item is about to go to. */
  target: boolean;
  /** A dragged item is over it. */
  over: boolean;
  drag: PlanDrag;
  onTap: () => void;
  onToggle: (item: TaskItem) => void;
  onOpenTicket: (id: string) => void;
};

const tapHandler = (onTap: () => void) => (e: React.MouseEvent) => {
  if ((e.target as HTMLElement).closest("button, a")) return;
  onTap();
};

export function WeekdayHeader({
  days,
  withDates,
  todayYmd,
  selectedDay,
  onPick,
}: {
  days: Date[];
  withDates?: boolean;
  todayYmd?: string;
  selectedDay?: string;
  onPick?: (day: string) => void;
}) {
  return (
    <div className="mb-1.5 grid grid-cols-7 text-[0.6875rem] font-medium uppercase tracking-wider text-fg-subtle lg:px-0.5">
      {days.map((d) => {
        const day = ymd(d);
        if (!withDates) {
          return (
            <div key={day} className="text-center lg:px-1.5 lg:text-start">
              {d.toLocaleDateString(LOCALE, { weekday: "short" })}
            </div>
          );
        }
        return (
          <button
            key={day}
            type="button"
            onClick={() => onPick?.(day)}
            aria-pressed={day === selectedDay}
            aria-current={day === todayYmd ? "date" : undefined}
            className={cn("flex items-baseline gap-1.5 rounded-lg px-2 py-1 text-start cursor-pointer hover:text-fg", day === todayYmd && "text-fg", day === selectedDay && "bg-surface-2 text-fg")}
          >
            {d.toLocaleDateString(LOCALE, { weekday: "short" })}
            <span className={cn("font-display text-sm normal-case tracking-normal", day === todayYmd && "rounded-full bg-primary px-1.5 text-primary-fg")}>{d.getDate()}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The day number: a circle on phones (iOS-style), a small pill on wide screens. */
function DayNumber({
  day,
  todayYmd,
  inMonth = true,
  selected,
  target,
  over,
  wideLabel,
  count,
  onTap,
}: Pick<CellProps, "day" | "todayYmd" | "selected" | "target" | "over" | "onTap"> & { inMonth?: boolean; wideLabel?: string; count: number }) {
  const d = parseYmd(day);
  const isToday = day === todayYmd;
  let tone: string;
  if (over) tone = "bg-primary text-primary-fg font-semibold scale-110 lg:scale-100";
  else if (target) tone = "ring-2 ring-primary text-fg font-semibold";
  else if (isToday) tone = cn("font-semibold lg:bg-primary lg:text-primary-fg", selected ? "bg-primary text-primary-fg" : "text-primary");
  else if (!inMonth) tone = "text-fg-subtle";
  else if (selected) tone = "max-lg:bg-surface-3 max-lg:text-fg font-semibold lg:text-fg";
  else tone = day < todayYmd ? "text-fg-subtle" : "text-fg";
  return (
    <button
      type="button"
      // The whole cell takes a click; the number is its keyboard and screen-reader handle.
      onClick={onTap}
      aria-pressed={selected}
      aria-current={isToday ? "date" : undefined}
      aria-label={`${d.toLocaleDateString(LOCALE, { weekday: "long", month: "long", day: "numeric" })}, ${count} ${count === 1 ? "item" : "items"}`}
      className={cn(
        "grid h-8 min-w-8 cursor-pointer place-items-center rounded-full tabular-nums transition-[transform,background-color] duration-150 lg:w-fit",
        "text-[0.9375rem] lg:h-6 lg:min-w-6 lg:px-1.5 lg:text-xs",
        tone,
      )}
    >
      <span>
        {wideLabel && <span className="hidden lg:inline">{wideLabel} </span>}
        {d.getDate()}
      </span>
    </button>
  );
}

function Dots({ items, events, feedColor, max = 4, faded }: { items: TaskItem[]; events: PlanEvent[]; feedColor: Map<string, string>; max?: number; faded?: boolean }) {
  const all = [...events.map((e) => ({ key: e.id, color: tone(feedColor.get(e.feedId) ?? "blue").dot, done: false })), ...items.map((i) => ({ key: i.id, color: i.kind === "ticket" ? tone(i.ticket.board.color).dot : "var(--color-fg)", done: i.done }))];
  return (
    <div className={cn("flex h-1.5 justify-center gap-[3px]", faded && "opacity-35")}>
      {all.slice(0, max).map((x) => (
        <span key={x.key} className={cn("h-1.5 w-1.5 rounded-full", x.done && "opacity-35")} style={{ backgroundColor: x.color }} />
      ))}
    </div>
  );
}

export function MonthCell({ inMonth, edge, ...p }: CellProps & { inMonth: boolean; edge: boolean }) {
  const date = parseYmd(p.day);
  const entries = [...p.events.map((e) => ({ kind: "event" as const, e })), ...p.items.map((item) => ({ kind: "item" as const, item }))];
  const shown = entries.slice(0, MONTH_CELL_LIMIT);
  const more = entries.length - shown.length;
  const wideLabel = date.getDate() === 1 ? date.toLocaleDateString(LOCALE, { month: "short" }) : undefined;
  return (
    <div
      data-drop={p.preview ? undefined : `day:${p.day}`}
      onClick={tapHandler(p.onTap)}
      className={cn(
        "relative flex min-w-0 cursor-pointer flex-col items-center gap-1 py-1 transition-colors select-none",
        "lg:block lg:min-h-[7.25rem] lg:p-1.5",
        !edge && "lg:border-l lg:border-border",
        inMonth ? "lg:hover:bg-surface-2/40" : "lg:bg-bg",
        p.selected && "lg:bg-surface-2/70",
        p.target && "lg:bg-primary-soft/60 lg:shadow-[inset_0_0_0_2px_var(--color-primary)]",
        p.over && "lg:bg-primary-soft lg:shadow-[inset_0_0_0_2px_var(--color-primary)]",
      )}
    >
      <DayNumber {...p} inMonth={inMonth} wideLabel={wideLabel} count={entries.length} />
      <div className="lg:hidden">
        <Dots items={p.items} events={p.events} feedColor={p.feedColor} faded={!inMonth} />
      </div>
      <div className={cn("mt-1 hidden space-y-0.5 lg:block", !inMonth && "opacity-45")}>
        {shown.map((x) =>
          x.kind === "event" ? (
            <EventChip key={x.e.id} event={x.e} color={p.feedColor.get(x.e.feedId) ?? "blue"} />
          ) : (
            <DayChip key={x.item.id} item={x.item} {...p} />
          ),
        )}
        {more > 0 && <div className="rounded-md px-1.5 py-0.5 text-[0.6875rem] text-fg-subtle hover:text-fg">+{more} more</div>}
      </div>
      {p.over && (
        <span className="pointer-events-none absolute inset-x-1 bottom-1 hidden rounded-md bg-primary py-0.5 text-center text-[0.625rem] font-medium text-primary-fg lg:block">Drop here</span>
      )}
    </div>
  );
}

/** Phones, week view: seven days in a row — tap one to open it. */
export function StripCell(p: CellProps) {
  const d = parseYmd(p.day);
  const n = p.items.length + p.events.length;
  return (
    <div
      data-drop={p.preview ? undefined : `day:${p.day}`}
      onClick={tapHandler(p.onTap)}
      className={cn(
        "flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-xl py-2 transition-colors select-none",
        p.over && "bg-primary-soft",
        p.selected && !p.over && "bg-surface-2",
      )}
    >
      <span className={cn("text-[0.625rem] font-medium uppercase tracking-wider", p.day === p.todayYmd ? "text-primary" : "text-fg-subtle")}>{d.toLocaleDateString(LOCALE, { weekday: "narrow" })}</span>
      <DayNumber {...p} count={n} />
      <Dots items={p.items} events={p.events} feedColor={p.feedColor} max={3} />
      <span className="h-3 text-[0.625rem] tabular-nums text-fg-subtle">{n > 3 ? `+${n - 3}` : ""}</span>
    </div>
  );
}

export function WeekColumn({ edge, ...p }: CellProps & { edge: boolean }) {
  return (
    <div
      data-drop={p.preview ? undefined : `day:${p.day}`}
      onClick={tapHandler(p.onTap)}
      className={cn(
        "relative min-h-[30rem] min-w-0 cursor-pointer space-y-1 p-1.5 transition-colors",
        !edge && "border-l border-border",
        p.day === p.todayYmd && "bg-surface-2/40",
        p.selected && "bg-surface-2/70",
        p.target && "bg-primary-soft/60 shadow-[inset_0_0_0_2px_var(--color-primary)]",
        p.over && "bg-primary-soft shadow-[inset_0_0_0_2px_var(--color-primary)]",
      )}
    >
      {p.events.map((e) => (
        <EventChip key={e.id} event={e} color={p.feedColor.get(e.feedId) ?? "blue"} roomy />
      ))}
      {p.items.map((item) => (
        <DayChip key={item.id} item={item} roomy {...p} />
      ))}
    </div>
  );
}

/** The chosen day, beside the calendar on wide screens. */
export function DayPanel(p: CellProps & { onPick: (i: TaskItem) => void; pickedId: string | null }) {
  const { label, sublabel } = dayLabel(p.day, p.todayYmd);
  const n = p.items.length;
  return (
    <section
      data-drop={`day:${p.day}`}
      className={cn(
        "hidden max-h-[46%] min-h-0 shrink-0 flex-col rounded-2xl border border-border bg-surface transition-colors lg:flex",
        p.over && "border-primary bg-primary-soft/40 ring-2 ring-primary/30",
      )}
    >
      <div className="flex items-baseline gap-2 px-4 pt-3.5 pb-2">
        <span className="font-display text-[1.1rem] font-medium">{label}</span>
        <span className="text-xs text-fg-subtle">{sublabel}</span>
        <span className="ml-auto text-[0.6875rem] tabular-nums text-fg-subtle">
          {n} {n === 1 ? "item" : "items"}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2.5">
        <DayList {...p} draggable />
      </div>
    </section>
  );
}

/** A day's events and items as rows — the wide day panel and the phone sheet. */
export function DayList(p: CellProps & { onPick: (i: TaskItem) => void; pickedId: string | null; draggable: boolean }) {
  const empty = p.items.length === 0 && p.events.length === 0;
  return (
    <div className="space-y-1">
      {p.events.map((e) => (
        <EventChip key={e.id} event={e} color={p.feedColor.get(e.feedId) ?? "blue"} roomy />
      ))}
      {p.items.map((item) => (
        <DayRow key={item.id} item={item} {...p} />
      ))}
      {empty && (
        <p className="px-2 py-4 text-center text-xs text-fg-subtle">
          Nothing planned.{p.draggable && " Drop a task here."}
        </p>
      )}
    </div>
  );
}

function DayRow({ item, draggable, drag, onToggle, onOpenTicket, onPick, pickedId }: { item: TaskItem; draggable: boolean; drag: PlanDrag; onToggle: (i: TaskItem) => void; onOpenTicket: (id: string) => void; onPick: (i: TaskItem) => void; pickedId: string | null }) {
  const title = firstLine(item.title);
  const subtasks = itemSubtasks(item);
  const [open, setOpen] = React.useState(false);
  const ticket = item.kind === "ticket" ? item.ticket : null;
  const lifted = drag.active?.item.id === item.id;
  return (
    <div
      {...(draggable ? drag.source(item, item.done) : {})}
      className={cn(
        "group/row flex flex-row-reverse items-start gap-2 rounded-xl px-2 py-1.5 transition-colors",
        draggable && !item.done && "cursor-grab",
        pickedId === item.id ? "bg-primary-soft" : "hover:bg-surface-2",
        lifted && "opacity-35",
      )}
    >
      <span className="flex h-8 shrink-0 items-center">
        <ItemMark item={item} onToggle={onToggle} roomy />
      </span>
      <div className="min-w-0 flex-1 py-1.5" dir={textDirection(title)}>
        {ticket ? (
          <button type="button" onClick={() => onOpenTicket(ticket.id)} className={cn("line-clamp-2 min-h-6 w-full wrap-anywhere text-start text-sm leading-5 cursor-pointer hover:underline", item.done && "text-fg-muted line-through")}>
            {ticket.number != null && <span className="text-fg-subtle">#{ticket.number} </span>}
            {title}
          </button>
        ) : (
          <span className={cn("line-clamp-2 wrap-anywhere text-sm leading-5", item.done && "text-fg-muted line-through")}>{title}</span>
        )}
        {(ticket || subtasks.length > 0) && (
          <span className="mt-0.5 flex items-center gap-2 text-[0.6875rem] text-fg-subtle">
            {ticket && (
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tone(ticket.board.color).dot }} />
                <span dir="auto">{ticket.board.name}</span>
              </span>
            )}
            {subtasks.length > 0 && <SubtaskToggle items={subtasks} open={open} onClick={() => setOpen((v) => !v)} />}
          </span>
        )}
        {subtasks.length > 0 && <SubtaskList items={subtasks} open={open} onEdit={(e) => enqueueSubtaskEdit(item, e)} readOnly={item.done} />}
      </div>
      {!item.done && (
        <button
          type="button"
          data-no-drag
          onClick={() => onPick(item)}
          aria-label={`Move “${title}” to another day`}
          title="Move to another day"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-fg-subtle transition-colors hover:bg-surface-3 hover:text-fg cursor-pointer"
        >
          <CalendarClock className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

// ── chips ─────────────────────────────────────────────────────────────────────

function EventChip({ event, color, roomy }: { event: PlanEvent; color: string; roomy?: boolean }) {
  const t = tone(color);
  const time = eventTime(event);
  return (
    <div
      title={[time, event.title, event.location].filter(Boolean).join(" · ")}
      dir={textDirection(event.title)}
      className={cn(
        "flex min-w-0 items-center gap-1.5 rounded-md px-1.5 text-start",
        roomy ? "py-1 text-[0.8125rem]" : "py-0.5 text-[0.6875rem]",
        event.allDay ? "font-medium" : "text-fg-muted",
      )}
      style={event.allDay ? { backgroundColor: t.bg, color: t.fg } : { boxShadow: `inset 2px 0 0 ${t.dot}` }}
    >
      {time && <span className="shrink-0 tabular-nums text-fg-subtle" dir="ltr">{time}</span>}
      <span className={cn("min-w-0", roomy ? "line-clamp-2" : "truncate")}>{event.title}</span>
    </div>
  );
}

/** A task's check, or a ticket's board dot. */
function ItemMark({ item, onToggle, roomy }: { item: TaskItem; onToggle?: (i: TaskItem) => void; roomy?: boolean }) {
  if (item.kind === "ticket") {
    return <span className={cn("shrink-0 rounded-full", roomy ? "mx-1 h-2 w-2" : "mt-1 h-1.5 w-1.5")} style={{ backgroundColor: tone(item.ticket.board.color).dot }} />;
  }
  return (
    <button
      type="button"
      data-no-drag
      onClick={() => onToggle?.(item)}
      aria-label={`${item.done ? "Mark not done" : "Mark done"}: ${firstLine(item.title)}`}
      data-checked={item.done}
      className={cn("kb-check shrink-0 cursor-pointer", roomy ? "!h-[1.125rem] !w-[1.125rem] [--kb-hit:-0.4rem]" : "mt-px !h-3 !w-3 !border [--kb-hit:-0.25rem]")}
    >
      <Check className={roomy ? "h-3 w-3" : "h-2 w-2"} strokeWidth={3} />
    </button>
  );
}

/** An item inside a calendar day: draggable on the live page, a picture on neighbours. */
function DayChip({ item, roomy, preview, drag, onToggle, onOpenTicket }: CellProps & { item: TaskItem; roomy?: boolean }) {
  if (preview) return <ItemChip item={item} roomy={roomy} />;
  const lifted = drag.active?.item.id === item.id;
  return (
    <div {...drag.source(item, item.done)} className={cn(lifted && "opacity-30")}>
      <ItemChip item={item} roomy={roomy} onToggle={onToggle} onOpenTicket={onOpenTicket} />
    </div>
  );
}

export function ItemChip({ item, roomy, overlay, onToggle, onOpenTicket }: { item: TaskItem; roomy?: boolean; overlay?: boolean; onToggle?: (i: TaskItem) => void; onOpenTicket?: (id: string) => void }) {
  const title = firstLine(item.title);
  const ticket = item.kind === "ticket" ? item.ticket : null;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-row-reverse items-start gap-1 rounded-md text-start transition-colors",
        roomy ? "px-1.5 py-1.5 text-[0.8125rem] leading-5" : "px-1.5 py-0.5 text-[0.6875rem] leading-4",
        overlay ? "rounded-xl border border-border-strong bg-surface shadow-xl" : item.done ? "bg-transparent" : "cursor-grab bg-surface-2/80 hover:bg-surface-3",
        item.done && !overlay && "opacity-60",
      )}
    >
      <span className={cn("flex shrink-0", roomy ? "mt-0.5" : "")}>
        <ItemMark item={item} onToggle={onToggle} roomy={roomy && !ticket} />
      </span>
      {ticket && !overlay ? (
        <button
          type="button"
          dir={textDirection(title)}
          onClick={() => onOpenTicket?.(ticket.id)}
          className={cn("min-w-0 flex-1 text-start cursor-pointer", roomy ? "line-clamp-2 wrap-anywhere" : "truncate", item.done && "line-through")}
          title={title}
        >
          {ticket.number != null && <span className="text-fg-subtle">#{ticket.number} </span>}
          {title}
        </button>
      ) : (
        <span dir={textDirection(title)} className={cn("min-w-0 flex-1", roomy ? "line-clamp-2 wrap-anywhere" : "truncate", item.done && "line-through")} title={title}>
          {ticket?.number != null && <span className="text-fg-subtle">#{ticket.number} </span>}
          {title}
        </span>
      )}
    </div>
  );
}
