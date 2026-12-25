"use client";

import { Check, ChevronRight, Inbox, UsersRound } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { type Priority } from "@/lib/constants";
import type { OthersGroup, SectionKey, TaskItem, TodayBoard, TodayNote, TodaySection } from "@/lib/today-model";
import { type CompleteChoice, type SubtaskEdit } from "./subtasks";
import type { SubtaskItem } from "@/lib/subtask-list";
import { type DayPart, type PlanEntry } from "@/lib/day-plan";
import { ArrangeList, SplitToggle } from "./day-arrange";
import { Row } from "./task-row";

// ── Sections & rows ──────────────────────────────────────────────────────────

const SECTION_TONE: Record<SectionKey, string> = {
  overdue: "text-danger",
  today: "text-fg",
  tomorrow: "text-fg",
  week: "text-fg",
  later: "text-fg-muted",
  inbox: "text-fg",
  done: "text-success",
};

type SectionArrange = {
  split: boolean;
  onToggleSplit: () => void;
  nowPart: DayPart | null;
  onArrange: (entries: PlanEntry[]) => void;
  onPart: (item: TaskItem, part: DayPart | null) => void;
};

export function Section({
  section,
  open,
  onToggle,
  todayYmd,
  boards,
  focusId,
  arrange,
  ...actions
}: {
  section: TodaySection;
  open: boolean;
  onToggle: () => void;
  todayYmd: string;
  boards: TodayBoard[];
  focusId?: string | null;
  /** Today and Tomorrow: drag to order, and the optional morning / afternoon / evening split. */
  arrange?: SectionArrange;
  onToggleDone: (i: TaskItem) => void;
  onReschedule: (i: TaskItem, day: string | null) => void;
  onPriority: (i: TaskItem, p: Priority) => void;
  onDelete: (n: TodayNote) => void;
  onMoveToBoard: (n: TodayNote, b: TodayBoard) => void;
  onEditNote: (n: TodayNote, body: string) => void;
  onSubtask: (i: TaskItem, e: SubtaskEdit) => void;
  onAssign?: (i: TaskItem, userIds: string[]) => void;
  meId?: string | null;
  confirmComplete: (title: string, subtasks: SubtaskItem[] | undefined) => Promise<CompleteChoice>;
}) {
  const count = section.items.length;
  const isEmptyToday = section.key === "today" && count === 0;
  const Icon = section.key === "inbox" ? Inbox : section.key === "done" ? Check : null;

  return (
    <section className={cn("rounded-2xl border border-border bg-surface", section.key === "today" && "kb-today")}>
      <div className="flex items-center gap-1 pe-2">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-w-0 flex-1 items-center gap-2 py-3 ps-4 pe-2 text-start cursor-pointer"
      >
        <span className={cn("grid h-5 w-5 place-items-center text-fg-subtle transition-transform", open && "rotate-90")}>
          <ChevronRight className="h-4 w-4" />
        </span>
        {Icon && <Icon className={cn("h-4 w-4", SECTION_TONE[section.key])} />}
        <span className={cn("font-display text-[1.15rem] font-medium leading-none", SECTION_TONE[section.key])}>{section.label}</span>
        {section.sublabel && <span className="text-xs text-fg-subtle">{section.sublabel}</span>}
        <span
          key={count}
          className={cn(
            "kb-count-pop ml-auto rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold tabular-nums",
            section.key === "overdue" && count > 0 ? "bg-danger text-danger-fg" : "bg-surface-2 text-fg-muted",
          )}
        >
          {count}
        </span>
      </button>
      {arrange && open && count > 0 && <SplitToggle on={arrange.split} onClick={arrange.onToggleSplit} />}
      </div>

      {open && (
        <div className="animate-fade-in px-2 pb-2">
          {isEmptyToday && (
            <p className="px-3 pb-3 text-sm text-fg-subtle">Nothing on today&apos;s list. Add something above, or give a task from Inbox a day.</p>
          )}
          {arrange && count > 0 ? (
            <ArrangeList
              items={section.items}
              split={arrange.split}
              nowPart={arrange.nowPart}
              onArrange={arrange.onArrange}
              renderRow={(it, step) => (
                <Row
                  item={it}
                  todayYmd={todayYmd}
                  boards={boards}
                  showDay={false}
                  highlight={focusId === it.id}
                  step={step}
                  onPart={arrange.split ? (part) => arrange.onPart(it, part) : undefined}
                  {...actions}
                />
              )}
            />
          ) : section.groups ? (
            section.groups.map((g) => (
              <div key={g.day} className="mb-1">
                <div className="flex items-baseline gap-2 px-3 pt-2 pb-1">
                  <span className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">{g.label}</span>
                  <span className="text-[0.6875rem] text-fg-subtle">{g.sublabel}</span>
                </div>
                {g.items.map((it) => (
                  <Row key={it.id} item={it} todayYmd={todayYmd} boards={boards} showDay={false} highlight={focusId === it.id} {...actions} />
                ))}
              </div>
            ))
          ) : (
            section.items.map((it) => (
              <Row
                key={it.id}
                item={it}
                todayYmd={todayYmd}
                boards={boards}
                showDay={section.key === "overdue" || section.key === "later" || section.key === "done"}
                highlight={focusId === it.id}
                {...actions}
              />
            ))
          )}
        </div>
      )}
    </section>
  );
}

// ── Assigned to others ───────────────────────────────────────────────────────

/**
 * Open work that's someone else's: kept off the day, one tap away. Closed by
 * default; grouped by person, soonest first, each row still takeable.
 */
export function OthersShelf({
  groups,
  count,
  open,
  onToggle,
  todayYmd,
  boards,
  meId,
  focusId,
  ...actions
}: {
  groups: OthersGroup[];
  count: number;
  open: boolean;
  onToggle: () => void;
  todayYmd: string;
  boards: TodayBoard[];
  meId?: string | null;
  focusId?: string | null;
  onToggleDone: (i: TaskItem) => void;
  onReschedule: (i: TaskItem, day: string | null) => void;
  onPriority: (i: TaskItem, p: Priority) => void;
  onDelete: (n: TodayNote) => void;
  onMoveToBoard: (n: TodayNote, b: TodayBoard) => void;
  onEditNote: (n: TodayNote, body: string) => void;
  onSubtask: (i: TaskItem, e: SubtaskEdit) => void;
  onAssign: (i: TaskItem, userIds: string[]) => void;
  confirmComplete: (title: string, subtasks: SubtaskItem[] | undefined) => Promise<CompleteChoice>;
}) {
  return (
    <section className={cn("rounded-2xl border border-dashed border-border transition-colors", open && "border-solid bg-surface")}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-3 text-start cursor-pointer">
        <span className={cn("grid h-5 w-5 place-items-center text-fg-subtle transition-transform", open && "rotate-90")}>
          <ChevronRight className="h-4 w-4" />
        </span>
        <UsersRound className="h-4 w-4 text-fg-muted" />
        <span className="font-display text-[1.05rem] font-medium leading-none text-fg-muted">Assigned to others</span>
        {!open && (
          <span className="flex -space-x-1.5 ps-1">
            {groups.slice(0, 4).map((g) => (
              <Avatar
                key={`${g.assignee.type}:${g.assignee.id}`}
                name={g.assignee.name}
                src={g.assignee.avatarUrl}
                color={g.assignee.color}
                isAgent={g.assignee.type === "agent"}
                size={18}
                className="ring-2 ring-bg"
              />
            ))}
          </span>
        )}
        <span className="ml-auto text-xs text-fg-subtle">{open ? "Not on your list" : ""}</span>
        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[0.6875rem] font-semibold tabular-nums text-fg-muted">{count}</span>
      </button>

      {open && (
        <div className="animate-fade-in px-2 pb-2">
          {groups.map((g) => (
            <div key={`${g.assignee.type}:${g.assignee.id}`} className="mb-1">
              <div className="flex items-center gap-2 px-3 pt-2 pb-1">
                <Avatar name={g.assignee.name} src={g.assignee.avatarUrl} color={g.assignee.color} isAgent={g.assignee.type === "agent"} size={18} />
                <span className="text-xs font-semibold text-fg-muted" dir="auto">{g.assignee.name}</span>
                <span className="text-[0.6875rem] tabular-nums text-fg-subtle">{g.items.length}</span>
              </div>
              {g.items.map((it) => (
                <Row key={it.id} item={it} todayYmd={todayYmd} boards={boards} meId={meId} showDay highlight={focusId === it.id} {...actions} />
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
