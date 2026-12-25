"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Clock3,
  CalendarDays,
  Flag,
  Ellipsis,
  Trash2,
  ArrowUpRight,
  FolderInput,
  Sparkles,
  MessageSquare,
  ListChecks,
  Pencil,
  ArrowUp,
  ArrowDown,
  UserRound,
  UserRoundCheck,
} from "lucide-react";
import { Menu, MenuItem } from "@/components/ui/menu";
import { tone } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PRIORITIES, PRIORITY_META, type Priority } from "@/lib/constants";
import { priorityMeta } from "@/lib/display";
import { dayLabel, itemOwnership, type TaskItem, type TodayNote, type TodayBoard } from "@/lib/today-model";
import { textDirection } from "@/lib/text-direction";
import { SubtaskList, SubtaskToggle, type CompleteChoice, type SubtaskEdit } from "./subtasks";
import type { SubtaskItem } from "@/lib/subtask-list";
import { DAY_PARTS, DAY_PART_LABEL, type DayPart } from "@/lib/day-plan";
import { PART_ICON, type StepMove } from "./day-arrange";
import { AssignMenu, PeopleOptions } from "./assign-menu";
import { DayPicker } from "./quick-add";

/** Ids completed from a row this session — their row in "Done" lands with a small entrance. */
const justCompleted = new Set<string>();
/** Check fills + mark draws + ring, then the row folds away and moves to Done. */
const COMPLETE_HOLD_MS = 480;
const COMPLETE_FOLD_MS = 280;

/** Half of the rail: day on top, menu below. The touch area runs past the edges into the row's padding. */
const RAIL_HALF =
  "relative grid h-6 w-7 place-items-center text-fg-subtle transition-colors hover:bg-surface-3 hover:text-fg cursor-pointer aria-expanded:bg-surface-3 aria-expanded:text-fg max-md:h-6.5 max-md:w-8 after:absolute after:-inset-x-2";

export function Row({
  item,
  todayYmd,
  boards,
  showDay,
  step,
  quiet,
  highlight,
  onToggleDone,
  onReschedule,
  onPriority,
  onDelete,
  onMoveToBoard,
  onEditNote,
  onSubtask,
  onAssign,
  onPart,
  meId,
  confirmComplete,
}: {
  item: TaskItem;
  todayYmd: string;
  boards: TodayBoard[];
  showDay: boolean;
  /** Today and Tomorrow: one step up or down the day, without dragging. */
  step?: StepMove;
  /** Today and Tomorrow, split: move it to a part of the day without dragging. */
  onPart?: (part: DayPart | null) => void;
  /** Focus: just the task, its board and priority — no columns, labels or counts; a plain task's menu is just Edit and Delete. */
  quiet?: boolean;
  highlight?: boolean;
  onToggleDone: (i: TaskItem, opts?: { completeSubtasks?: boolean }) => void;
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
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const subtasks = (item.kind === "note" ? item.note.subtasks : item.ticket.subtasks) ?? [];
  const [expanded, setExpanded] = React.useState(false);
  const [addingSub, setAddingSub] = React.useState(0);
  const [draft, setDraft] = React.useState(item.title);
  const [phase, setPhase] = React.useState<"idle" | "completing" | "leaving">("idle");
  const [landed] = React.useState(() => justCompleted.delete(item.id) && item.done);
  const pm = priorityMeta(item.priority);
  const isTicket = item.kind === "ticket";
  const ticket = isTicket ? item.ticket : null;
  const note = !isTicket ? item.note : null;
  const firstLine = item.title.split("\n")[0];
  const extra = item.title.split("\n").length > 1;
  const dayMeta = item.day ? dayLabel(item.day, todayYmd) : null;
  // Title and meta line follow the title's language, tickets and plain tasks alike:
  // a Hebrew task reads from the right, an English one from the left.
  const dir = textDirection(firstLine);
  const ownership = itemOwnership(item, meId);
  const board = ticket ? boards.find((b) => b.id === ticket.board.id) : undefined;
  const canAssign = !!ticket && !!onAssign && !!meId && !item.done;
  const hasMenu = !quiet || !!note || !!step?.up || !!step?.down;

  // A server echo or undo that flips the item back resets the choreography.
  const [seenDone, setSeenDone] = React.useState(item.done);
  if (seenDone !== item.done) {
    setSeenDone(item.done);
    setPhase("idle");
  }

  async function check() {
    if (phase !== "idle") return;
    if (item.done) {
      onToggleDone(item);
      return;
    }
    const choice = await confirmComplete(item.title, subtasks);
    if (!choice) return;
    const opts = { completeSubtasks: choice === "all" };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPhase("completing");
    try {
      navigator.vibrate?.(8);
    } catch {}
    setTimeout(() => setPhase("leaving"), reduce ? 0 : COMPLETE_HOLD_MS);
    setTimeout(() => {
      justCompleted.add(item.id);
      onToggleDone(item, opts);
    }, reduce ? 0 : COMPLETE_HOLD_MS + COMPLETE_FOLD_MS);
    // If the row is still here (the write failed), bring it back.
    setTimeout(() => setPhase("idle"), COMPLETE_HOLD_MS + COMPLETE_FOLD_MS + 1500);
  }

  const titleEl = editing && note ? (
    <textarea
      autoFocus
      dir="auto"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setEditing(false);
        onEditNote(note, draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
        if (e.key === "Escape") {
          e.preventDefault();
          setDraft(item.title);
          setEditing(false);
        }
      }}
      rows={Math.min(6, draft.split("\n").length)}
      aria-label="Task"
      className="max-h-60 w-full resize-none rounded-md bg-surface-2 px-2 py-1 [field-sizing:content] text-[0.95rem] leading-6 text-fg focus:outline-none"
    />
  ) : isTicket ? (
    <Link
      href={`/today?ticket=${item.id}`}
      scroll={false}
      className="kb-row-title line-clamp-2 block wrap-anywhere text-start text-[0.95rem] leading-6 text-fg hover:underline underline-offset-2 decoration-border-strong"
      title={item.title}
    >
      <span className="kb-strike">{firstLine}</span>
    </Link>
  ) : (
    <button
      type="button"
      onClick={() => {
        setDraft(item.title);
        setEditing(true);
      }}
      className="kb-row-title line-clamp-2 block w-full wrap-anywhere text-start text-[0.95rem] leading-6 text-fg cursor-text"
      title={item.title}
    >
      <span className="kb-strike">{firstLine}</span>
      {extra && <span className="text-fg-subtle"> …</span>}
      <span className="sr-only">, edit</span>
    </button>
  );

  return (
    <div className={cn("kb-row-wrap", phase === "leaving" && "is-leaving")}>
    <div
      id={`task-${item.id}`}
      className={cn(
        // Mirrored: done on the right, day and menu on the left, in every language.
        "group flex flex-row-reverse items-start gap-2.5 rounded-xl py-2 ps-2 pe-3 transition-colors hover:bg-surface-2/70",
        item.done && "kb-row-done",
        highlight && "bg-primary-soft/50",
        phase !== "idle" && "is-completing",
        landed && "animate-row-in kb-row-landed",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-row-reverse items-start gap-3 self-center">
      <button
        type="button"
        onClick={check}
        role="checkbox"
        aria-checked={item.done || phase !== "idle"}
        aria-label={`Done: ${firstLine}`}
        data-checked={item.done || phase !== "idle"}
        data-no-drag
        className="kb-check mt-px cursor-pointer disabled:opacity-40"
      >
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
      </button>

      <div className="min-w-0 flex-1" dir={dir}>
        {titleEl}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.75rem] text-fg-subtle">
          {ticket && (
            <Link href={`/boards/${ticket.board.slug}`} className="-my-1 inline-flex items-center gap-1 py-1 hover:text-fg" dir="auto">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tone(ticket.board.color).dot }} />
              {ticket.board.name}
              {!quiet && ticket.number != null && <span className="text-fg-subtle">#{ticket.number}</span>}
            </Link>
          )}
          {!quiet && ticket && !ticket.isDone && ticket.columnName && <span className="text-fg-subtle" dir="auto">{ticket.columnName}</span>}
          {!quiet && canAssign && ownership === "open" && (
            <AssignMenu ticket={ticket!} people={board?.people} meId={meId!} onAssign={(ids) => onAssign!(item, ids)}>
              <button type="button" className="inline-flex items-center gap-1 rounded-full border border-dashed border-border-strong px-1.5 py-px text-fg-subtle hover:border-fg-subtle hover:text-fg cursor-pointer" title="Take it, or hand it to someone">
                <UserRound className="h-3 w-3" /> {ticket!.assignees?.[0]?.name ?? "Unassigned"}
              </button>
            </AssignMenu>
          )}
          {subtasks.length > 0 && <SubtaskToggle items={subtasks} open={expanded} onClick={() => setExpanded((v) => !v)} />}
          {!quiet && ticket && ticket.commentCount > 0 && (
            <span className="inline-flex items-center gap-1">
              <MessageSquare className="h-3 w-3" aria-hidden /> {ticket.commentCount}
              <span className="sr-only">{ticket.commentCount === 1 ? "comment" : "comments"}</span>
            </span>
          )}
          {!quiet && ticket?.labels.map((l) => (
            <span key={l.id} className="inline-flex items-center gap-1 rounded-full px-1.5 py-px" style={{ backgroundColor: tone(l.color).bg, color: tone(l.color).fg }}>
              <span dir="auto">{l.name}</span>
            </span>
          ))}
          {(quiet ? item.priority === "high" || item.priority === "urgent" : item.priority !== "none") && (
            <span className="inline-flex items-center gap-1" style={{ color: pm.color }}>
              <Flag className="h-3 w-3" /> {pm.label}
            </span>
          )}
          {showDay && dayMeta && (
            <span className={cn("inline-flex items-center gap-1", item.day && item.day < todayYmd && !item.done && "text-danger")}>
              <CalendarDays className="h-3 w-3" /> {dayMeta.label}
              {!quiet && dayMeta.sublabel && ` · ${dayMeta.sublabel}`}
            </span>
          )}
          {!quiet && ticket?.createdByType === "agent" && (
            <span className="inline-flex items-center gap-1 text-fg-subtle" title="Added by an agent">
              <Sparkles className="h-3 w-3" aria-hidden />
              <span className="sr-only">Added by an agent</span>
            </span>
          )}
        </div>
        {(subtasks.length > 0 || addingSub > 0) && (
          <div data-no-drag>
          <SubtaskList items={subtasks} open={expanded} autoAdd={addingSub} onEdit={(e) => onSubtask(item, e)} readOnly={item.done} />
          </div>
        )}
      </div>
      </div>

      <div
        data-no-drag
        className={cn(
          "shrink-0 divide-y divide-border rounded-lg bg-surface-2 ring-border transition-opacity group-hover:bg-surface group-hover:ring-1",
          "[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-within:opacity-100 has-aria-expanded:opacity-100",
          hasMenu && "-my-1",
        )}
      >
        <DayPicker value={item.day} todayYmd={todayYmd} onChange={(d) => onReschedule(item, d)}>
          <button type="button" className={cn(RAIL_HALF, hasMenu ? "rounded-t-lg after:-top-2 after:bottom-0" : "rounded-lg after:-inset-y-2")} aria-label={`Schedule “${firstLine}”`} title="Schedule">
            <CalendarDays className="h-[0.9375rem] w-[0.9375rem]" />
          </button>
        </DayPicker>
        {hasMenu && <Menu
          contentClassName="w-52"
          trigger={
            <button type="button" className={cn(RAIL_HALF, "rounded-b-lg after:top-0 after:-bottom-2")} aria-label={`More for “${firstLine}”`} title="More">
              <Ellipsis className="h-[0.9375rem] w-[0.9375rem]" strokeWidth={2.5} />
            </button>
          }
        >
          {(close) => (
            <>
              {note && (
                <MenuItem
                  onClick={() => {
                    setDraft(item.title);
                    setEditing(true);
                    close();
                  }}
                >
                  <Pencil className="h-4 w-4 text-fg-subtle" /> Edit
                </MenuItem>
              )}
              {!item.done && step?.up && (
                <MenuItem
                  onClick={() => {
                    close();
                    step.up!();
                  }}
                >
                  <ArrowUp className="h-4 w-4 text-fg-subtle" /> Move up
                </MenuItem>
              )}
              {!item.done && step?.down && (
                <MenuItem
                  onClick={() => {
                    close();
                    step.down!();
                  }}
                >
                  <ArrowDown className="h-4 w-4 text-fg-subtle" /> Move down
                </MenuItem>
              )}
              {!quiet && !item.done && (
                <MenuItem
                  onClick={() => {
                    setExpanded(true);
                    setAddingSub((n) => n + 1);
                    close();
                  }}
                >
                  <ListChecks className="h-4 w-4 text-fg-subtle" /> {subtasks.length ? "Add a subtask" : "Break into subtasks"}
                </MenuItem>
              )}
              {onPart && !item.done && (
                <>
                  <div className="px-2.5 pt-2 pb-1 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">Time of day</div>
                  <div className="grid grid-cols-2 gap-1 px-2 pb-1">
                    {([null, ...DAY_PARTS] as (DayPart | null)[]).map((p) => {
                      const Icon = p ? PART_ICON[p] : Clock3;
                      return (
                        <button
                          key={p ?? "anytime"}
                          type="button"
                          role="menuitemradio"
                          aria-checked={(item.part ?? null) === p}
                          onClick={() => {
                            onPart(p);
                            close();
                          }}
                          className={cn(
                            "flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[0.8125rem] text-fg-muted hover:bg-surface-2 hover:text-fg cursor-pointer",
                            (item.part ?? null) === p && "bg-surface-2 text-fg ring-1 ring-border-strong",
                          )}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          {p ? DAY_PART_LABEL[p] : "Anytime"}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              {!quiet && (
                <>
                  {ticket && (
                    <MenuItem
                      onClick={() => {
                        close();
                        router.push(`/boards/${ticket.board.slug}?ticket=${ticket.id}`);
                      }}
                    >
                      <ArrowUpRight className="h-4 w-4 text-fg-subtle" /> Open on board
                    </MenuItem>
                  )}
                  {canAssign && ownership !== "mine" && (
                    <MenuItem
                      onClick={() => {
                        onAssign!(item, [meId!]);
                        close();
                      }}
                    >
                      <UserRoundCheck className="h-4 w-4 text-fg-subtle" /> Take it
                    </MenuItem>
                  )}
                  {canAssign && (board?.people?.length ?? 0) > 1 && (
                    <>
                      <div className="px-2.5 pt-2 pb-1 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">Assign to</div>
                      <div className="max-h-44 overflow-y-auto">
                        <PeopleOptions ticket={ticket!} people={board?.people} meId={meId!} onAssign={(ids) => onAssign!(item, ids)} close={close} skipMe />
                      </div>
                    </>
                  )}
                  <div className="px-2.5 pt-2 pb-1 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">Priority</div>
                  <div className="flex items-center gap-1 px-2 pb-1">
                    {PRIORITIES.map((p) => (
                      <button
                        key={p}
                        type="button"
                        role="menuitemradio"
                        aria-checked={item.priority === p}
                        aria-label={PRIORITY_META[p].label}
                        title={PRIORITY_META[p].label}
                        onClick={() => {
                          onPriority(item, p);
                          close();
                        }}
                        className={cn(
                          "grid h-9 flex-1 place-items-center rounded-md hover:bg-surface-2 cursor-pointer",
                          item.priority === p && "bg-surface-2 ring-1 ring-border-strong",
                        )}
                      >
                        <Flag className="h-3.5 w-3.5" style={{ color: PRIORITY_META[p].color }} />
                      </button>
                    ))}
                  </div>
                  {note && boards.length > 0 && (
                    <>
                      <div className="px-2.5 pt-2 pb-1 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">Move to board</div>
                      <div className="max-h-44 overflow-y-auto">
                        {boards.map((b) => (
                          <MenuItem
                            key={b.id}
                            onClick={() => {
                              onMoveToBoard(note, b);
                              close();
                            }}
                          >
                            <FolderInput className="h-4 w-4 text-fg-subtle" />
                            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tone(b.color).dot }} />
                            <span className="truncate" dir="auto">{b.name}</span>
                          </MenuItem>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
              {note && (
                <>
                  <div className="my-1 h-px bg-border" />
                  <MenuItem
                    className="text-danger hover:bg-danger-soft"
                    onClick={() => {
                      onDelete(note);
                      close();
                    }}
                  >
                    <Trash2 className="h-4 w-4" /> Delete
                  </MenuItem>
                </>
              )}
            </>
          )}
        </Menu>}
      </div>
    </div>
    </div>
  );
}
