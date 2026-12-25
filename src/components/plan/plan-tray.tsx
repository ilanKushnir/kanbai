"use client";

import * as React from "react";
import { CalendarPlus, GripVertical, Inbox } from "lucide-react";
import { tone } from "@/components/ui/badge";
import { textDirection } from "@/lib/text-direction";
import { dayLabel, type TaskItem, firstLine, type TodayBoard } from "@/lib/today-model";
import { STAGE_META } from "@/lib/column-stage";
import { buildPlan, ticketStage, type PlanColumn } from "@/lib/plan-model";
import { cn } from "@/lib/utils";
import { type PlanDrag } from "./plan-drag";

// ── tray ──────────────────────────────────────────────────────────────────────

export function Tray({
  tab,
  onTab,
  counts,
  plan,
  boards,
  columns,
  boardFilter,
  onBoardFilter,
  pickedId,
  onPick,
  onOpenTicket,
  drag,
  dimmed,
}: {
  tab: "tasks" | "tickets";
  onTab: (t: "tasks" | "tickets") => void;
  counts: { tasks: number; tickets: number };
  plan: ReturnType<typeof buildPlan>;
  boards: TodayBoard[];
  columns: Map<string, PlanColumn>;
  boardFilter: string | null;
  onBoardFilter: (id: string | null) => void;
  pickedId: string | null;
  onPick: (item: TaskItem) => void;
  onOpenTicket: (id: string) => void;
  drag: PlanDrag;
  dimmed: boolean;
}) {
  const groups = tab === "tasks" ? plan.tray.tasks : plan.tray.tickets;
  const byBoard = (list: TaskItem[]) => (boardFilter ? list.filter((i) => i.kind === "ticket" && i.ticket.board.id === boardFilter) : list);
  const overdue = tab === "tickets" ? byBoard(groups.overdue) : groups.overdue;
  const undated = tab === "tickets" ? byBoard(groups.undated) : groups.undated;
  const boardsWithWork = boards.filter((b) => [...plan.tray.tickets.overdue, ...plan.tray.tickets.undated].some((i) => i.kind === "ticket" && i.ticket.board.id === b.id));
  const dragging = drag.active?.item ?? null;
  const canUnschedule = !!dragging?.day;
  const isOver = drag.active?.over === "tray";

  return (
    <aside
      aria-label="To plan"
      data-drop="tray"
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl border border-border bg-surface transition-[opacity,border-color,box-shadow]",
        canUnschedule && "border-dashed",
        isOver && canUnschedule && "border-solid border-primary ring-2 ring-primary/30",
        dimmed && "opacity-55",
      )}
    >
      <div className="px-4 pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-[1.1rem] font-medium">To plan</span>
          {canUnschedule ? (
            <span className="text-[0.6875rem] font-medium text-primary">Drop here to clear the date</span>
          ) : (
            <span className="flex items-center gap-1 text-[0.6875rem] text-fg-subtle">
              <GripVertical className="h-3 w-3" />
              <span className="lg:hidden">hold and drag, or tap</span>
              <span className="hidden lg:inline">drag onto a day, or</span>
              <CalendarPlus className="h-3 w-3" />
            </span>
          )}
        </div>
        <div role="group" aria-label="Show" className="mt-2.5 flex rounded-xl bg-surface-2 p-0.5 text-[0.8125rem]">
          {(["tasks", "tickets"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => onTab(t)}
              className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1 capitalize max-md:py-2 transition-colors cursor-pointer", tab === t ? "bg-surface text-fg shadow-sm" : "text-fg-subtle hover:text-fg")}
            >
              {t}
              <span className="text-[0.6875rem] tabular-nums text-fg-subtle">{counts[t]}</span>
            </button>
          ))}
        </div>
        {tab === "tickets" && boardsWithWork.length > 1 && (
          <div className="mt-2 flex flex-wrap gap-1">
            <FilterChip active={!boardFilter} onClick={() => onBoardFilter(null)}>
              All
            </FilterChip>
            {boardsWithWork.map((b) => (
              <FilterChip key={b.id} active={boardFilter === b.id} onClick={() => onBoardFilter(boardFilter === b.id ? null : b.id)}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tone(b.color).dot }} />
                <span dir="auto">{b.name}</span>
              </FilterChip>
            ))}
          </div>
        )}
      </div>

      <div className="mt-2 min-h-0 flex-1 px-2 pb-3 lg:overflow-y-auto lg:overscroll-contain">
        {overdue.length > 0 && (
          <TrayGroup label="Overdue" danger>
            {overdue.map((i) => (
              <TrayItem key={i.id} item={i} todayYmd={plan.todayYmd} columns={columns} picked={pickedId === i.id} onPick={onPick} onOpenTicket={onOpenTicket} drag={drag} />
            ))}
          </TrayGroup>
        )}
        <TrayGroup label={tab === "tasks" ? "No day yet" : "No due date"}>
          {undated.map((i) => (
            <TrayItem key={i.id} item={i} todayYmd={plan.todayYmd} columns={columns} picked={pickedId === i.id} onPick={onPick} onOpenTicket={onOpenTicket} drag={drag} />
          ))}
          {undated.length === 0 && (
            <p className="flex items-center gap-2 px-2 py-3 text-xs text-fg-subtle">
              <Inbox className="h-4 w-4" />
              {tab === "tasks" ? "Every task has a day." : "Every ticket has a due date."}
            </p>
          )}
        </TrayGroup>
      </div>
    </aside>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex max-w-[10rem] items-center gap-1 truncate rounded-full border px-2.5 py-0.5 text-[0.6875rem] transition-colors max-md:py-1.5 cursor-pointer",
        active ? "border-fg bg-fg text-bg" : "border-border text-fg-muted hover:border-border-strong hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

function TrayGroup({ label, danger, children }: { label: string; danger?: boolean; children: React.ReactNode }) {
  return (
    <div className="mt-2">
      <div className={cn("px-2 pb-1 text-[0.6875rem] font-medium uppercase tracking-wider", danger ? "text-danger" : "text-fg-subtle")}>{label}</div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function TrayItem({
  item,
  todayYmd,
  columns,
  picked,
  onPick,
  onOpenTicket,
  drag,
}: {
  item: TaskItem;
  todayYmd: string;
  columns: Map<string, PlanColumn>;
  picked: boolean;
  onPick: (i: TaskItem) => void;
  onOpenTicket: (id: string) => void;
  drag: PlanDrag;
}) {
  const title = firstLine(item.title);
  const ticket = item.kind === "ticket" ? item.ticket : null;
  const stage = ticket ? ticketStage(ticket, columns) : null;
  const lifted = drag.active?.item.id === item.id;
  return (
    <div
      {...drag.source(item)}
      className={cn(
        "group/tray flex cursor-grab flex-row-reverse items-center gap-1 rounded-xl border py-1.5 ps-1 pe-0.5 transition-[background-color,border-color,opacity]",
        picked ? "border-primary bg-primary-soft/60" : "border-transparent bg-surface-2/60 hover:border-border hover:bg-surface-2",
        lifted && "opacity-30",
      )}
    >
      <GripVertical className="h-4 w-4 shrink-0 text-fg-subtle transition-colors group-hover/tray:text-fg-muted" aria-hidden />
      <div className="min-w-0 flex-1 py-0.5" dir={textDirection(title)}>
        {ticket ? (
          <button type="button" onClick={() => onOpenTicket(ticket.id)} className="line-clamp-2 block w-full wrap-anywhere text-start text-[0.8125rem] leading-5 text-fg cursor-pointer hover:underline" title={title}>
            {title}
          </button>
        ) : (
          <span className="line-clamp-2 wrap-anywhere text-[0.8125rem] leading-5 text-fg" title={title}>
            {title}
          </span>
        )}
        {(ticket || (item.day && item.day < todayYmd)) && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.6875rem] text-fg-subtle">
            {ticket && (
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tone(ticket.board.color).dot }} />
                <span dir="auto">{ticket.board.name}</span>
                {ticket.number != null && <span>#{ticket.number}</span>}
              </span>
            )}
            {stage && stage !== "done" && <span>{STAGE_META[stage].label}</span>}
            {item.day && item.day < todayYmd && <span className="text-danger">{dayLabel(item.day, todayYmd).label}</span>}
          </div>
        )}
      </div>
      <button
        type="button"
        data-no-drag
        onClick={() => onPick(item)}
        aria-label={`Choose a day for “${title}”`}
        title="Choose a day"
        aria-pressed={picked}
        className={cn(
          "grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors cursor-pointer",
          picked ? "bg-primary text-primary-fg" : "text-fg-subtle hover:bg-surface-3 hover:text-fg",
        )}
      >
        <CalendarPlus className="h-4 w-4" />
      </button>
    </div>
  );
}
