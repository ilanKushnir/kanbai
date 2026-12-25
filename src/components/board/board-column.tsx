"use client";

import * as React from "react";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Plus, X, MoreHorizontal, ArrowLeft, ArrowRight, CircleCheck, ArrowUpDown, Trash2 } from "lucide-react";
import { Menu, MenuItem } from "@/components/ui/menu";
import { cn } from "@/lib/utils";
import { COLUMN_STAGES, STAGE_META, type ColumnStage } from "@/lib/column-stage";
import { isDenseSection, nextVisibleCount } from "@/lib/board-section-visibility";
import { SORT_OPTIONS, type SortKey } from "@/lib/board-sort";
import type { SerializedTicket } from "@/lib/serialize";
import {
  type AgentLite,
  COLLAPSE_SLACK,
  type ColumnMeta,
  type MemberLite,
  type NewAssignee,
  STAGE_BAND,
  STAGE_DOT,
  STAGE_FILL,
  type SectionData,
  sectionVisibleLimit,
  visibleSectionIds,
  zoneId,
} from "./board-model";
import { SortOptions } from "./board-toolbar";
import { AddCard } from "./add-card";
import { SortableTicket } from "./sortable-ticket";

export function Column({
  col,
  index,
  total,
  totalCount,
  sections,
  ticketsById,
  celebrateId,
  focusedId,
  dragging,
  zonesActive,
  allColumns,
  members,
  agents,
  currentUser,
  onMoveTo,
  onCardClick,
  onDone,
  onCreate,
  onRename,
  onSetWip,
  onSetStage,
  onSetSubStates,
  onMove,
  onDelete,
  sort,
  sortOverridden,
  onSort,
  onSortAll,
}: {
  col: ColumnMeta;
  index: number;
  total: number;
  totalCount: number;
  sections: SectionData[];
  ticketsById: Record<string, SerializedTicket>;
  celebrateId: string | null;
  focusedId: string | null;
  dragging: boolean;
  /** A drag is over this column → overlay its sub-state drop zones. */
  zonesActive: boolean;
  allColumns: ColumnMeta[];
  members: MemberLite[];
  agents: AgentLite[];
  currentUser?: { id: string; name: string } | null;
  onMoveTo: (ticketId: string, columnId: string, subState?: string) => void;
  onCardClick: (id: string) => void;
  onDone?: (id: string) => void;
  onCreate: (title: string, assignee?: NewAssignee | null) => void;
  onRename: (name: string) => void;
  onSetWip: (n: number | null) => void;
  onSetStage: (stage: ColumnStage) => void;
  onSetSubStates: (subStates: string[]) => void;
  onMove: (dir: "left" | "right") => void;
  onDelete: () => void;
  /** How this column is ordered, whether it chose that itself, and how to change it (null = back to the board's order). */
  sort: SortKey;
  sortOverridden: boolean;
  onSort: (key: SortKey | null) => void;
  onSortAll: (key: SortKey | undefined) => void;
}) {
  const dot = STAGE_DOT[col.stage];
  const overLimit = col.wipLimit != null && totalCount > col.wipLimit;
  const atLimit = col.wipLimit != null && totalCount === col.wipLimit;
  const [renaming, setRenaming] = React.useState(false);
  const [nameDraft, setNameDraft] = React.useState(col.name);
  const subStated = col.subStates.length > 0;

  const sectionProps = (s: SectionData) => ({
    id: s.key,
    ids: s.visibleIds,
    allCount: s.allIds.length,
    stage: col.stage,
    dragging,
    visibleLimit: sectionVisibleLimit(subStated),
    ticketsById,
    celebrateId,
    focusedId,
    allColumns,
    onMoveTo,
    onCardClick,
    onDone,
  });

  return (
    <div className="group/col flex w-[19rem] min-h-0 shrink-0 flex-col">
      <div className="mb-2 flex items-center gap-2 px-1">
        {col.stage === "done" ? (
          <CircleCheck className="h-3.5 w-3.5 shrink-0" style={{ color: dot }} aria-hidden />
        ) : (
          <span
            className={cn("h-2 w-2 shrink-0 rounded-full", col.stage === "intake" && "opacity-70")}
            style={{ backgroundColor: dot, boxShadow: col.stage === "active" ? `0 0 8px ${"var(--stage-active)"}` : undefined }}
          />
        )}
        {renaming ? (
          <input
            autoFocus
            dir="auto"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={() => {
              setRenaming(false);
              if (nameDraft.trim() && nameDraft !== col.name) onRename(nameDraft.trim());
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") {
                e.preventDefault();
                setNameDraft(col.name);
                setRenaming(false);
              }
            }}
            className="w-32 rounded border border-primary bg-surface px-1.5 py-0.5 text-sm font-semibold outline-none"
          />
        ) : (
          <span
            dir="auto"
            className={cn("truncate text-sm font-semibold", col.stage === "intake" && "text-fg-muted")}
            title={STAGE_META[col.stage].hint}
          >
            {col.name}
          </span>
        )}
        <span
          className={cn(
            "rounded-full px-1.5 py-0.5 text-[0.6875rem] font-medium tabular-nums",
            overLimit
              ? "bg-danger-soft text-danger"
              : atLimit
                ? "bg-warning-soft text-warning"
                : col.stage === "done"
                  ? "bg-success-soft/80 text-success"
                  : "bg-surface-2 text-fg-subtle",
          )}
          title={col.wipLimit ? `WIP limit ${col.wipLimit}` : undefined}
        >
          {totalCount}
          {col.wipLimit ? ` / ${col.wipLimit}` : ""}
        </span>

        <Menu
          align="end"
          className="ml-auto"
          contentClassName="w-64"
          trigger={
            <button
              className={cn(
                "inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[0.6875rem] font-medium transition-colors hover:bg-surface-2 hover:text-fg cursor-pointer",
                sortOverridden ? "bg-surface-2 text-fg-muted" : "text-fg-subtle",
              )}
              aria-label={`Sort ${col.name}, now by ${SORT_OPTIONS.find((o) => o.key === sort)?.label.toLowerCase()}`}
              title={`Sorted by ${SORT_OPTIONS.find((o) => o.key === sort)?.label.toLowerCase()}`}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              {SORT_OPTIONS.find((o) => o.key === sort)?.short}
            </button>
          }
        >
          {(close) => (
            <SortOptions
              title={`Sort “${col.name}”`}
              current={sort}
              onPick={(key) => {
                onSort(key);
                close();
              }}
              footer={
                <div className="mt-1 flex flex-col border-t border-border pt-1">
                  {sortOverridden && (
                    <MenuItem
                      onClick={() => {
                        onSort(null);
                        close();
                      }}
                    >
                      Use the board&apos;s order
                    </MenuItem>
                  )}
                  <MenuItem
                    onClick={() => {
                      onSortAll(sort === "due" ? undefined : sort);
                      close();
                    }}
                  >
                    Sort every column like this
                  </MenuItem>
                </div>
              }
            />
          )}
        </Menu>

        <Menu
          align="end"
          kind="dialog"
          label={`${col.name} options`}
          trigger={
            <button
              type="button"
              className="grid h-7 w-7 place-items-center rounded-md text-fg-subtle opacity-100 transition-opacity hover:bg-surface-2 hover:text-fg md:opacity-0 md:group-hover/col:opacity-100 md:focus-visible:opacity-100 md:aria-expanded:opacity-100 [@media(hover:none)]:opacity-100 cursor-pointer"
              aria-label={`${col.name} options`}
              title="Column options"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          }
        >
          {(close) => (
            <>
              <MenuItem
                onClick={() => {
                  close();
                  setNameDraft(col.name);
                  setRenaming(true);
                }}
              >
                Rename column
              </MenuItem>
              <div className="px-2.5 pb-1 pt-2 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
                WIP limit
              </div>
              <div className="flex flex-wrap gap-1 px-2 pb-1">
                {[0, 3, 5, 8].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={(col.wipLimit ?? 0) === n}
                    onClick={() => {
                      close();
                      onSetWip(n === 0 ? null : n);
                    }}
                    className={cn(
                      "rounded-md border px-2 py-1 text-xs cursor-pointer",
                      (col.wipLimit ?? 0) === n ? "border-primary bg-primary-soft text-primary-soft-fg" : "border-border hover:bg-surface-2",
                    )}
                  >
                    {n === 0 ? "None" : n}
                  </button>
                ))}
              </div>
              <div className="my-1 h-px bg-border" />
              <div className="px-2.5 pb-1 pt-1 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
                Sub-states
              </div>
              <div className="px-2 pb-1.5" onClick={(e) => e.stopPropagation()}>
                <SubStatesEditor value={col.subStates} onChange={onSetSubStates} />
              </div>
              <div className="my-1 h-px bg-border" />
              <div className="px-2.5 pb-1 pt-1 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
                Column type
              </div>
              {COLUMN_STAGES.map((s) => (
                <MenuItem
                  key={s}
                  active={col.stage === s}
                  onClick={() => {
                    close();
                    if (s !== col.stage) onSetStage(s);
                  }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: STAGE_DOT[s] }} />
                  <span className="flex-1">{STAGE_META[s].label}</span>
                  <span className="max-w-[9.5rem] truncate text-[0.625rem] text-fg-subtle">{STAGE_META[s].hint}</span>
                </MenuItem>
              ))}
              <div className="my-1 h-px bg-border" />
              <MenuItem
                disabled={index === 0}
                onClick={() => {
                  close();
                  onMove("left");
                }}
              >
                <ArrowLeft className="h-4 w-4" /> Move left
              </MenuItem>
              <MenuItem
                disabled={index === total - 1}
                onClick={() => {
                  close();
                  onMove("right");
                }}
              >
                <ArrowRight className="h-4 w-4" /> Move right
              </MenuItem>
              <div className="my-1 h-px bg-border" />
              <MenuItem className="text-danger hover:bg-danger-soft" onClick={() => { close(); onDelete(); }}>
                <Trash2 className="h-4 w-4" /> Delete column
              </MenuItem>
            </>
          )}
        </Menu>
      </div>

      {subStated ? (
        <div className={cn("relative flex min-h-0 flex-1 flex-col", overLimit && "rounded-2xl ring-1 ring-danger/30")}>
          <div data-col-scroll className={cn("flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pb-1", overLimit && "p-0.5")}>
            {sections.map((s) => (
              <Section key={s.key} {...sectionProps(s)} label={s.sub ?? undefined} count={s.allIds.length} />
            ))}
            {sections.reduce((n, s) => n + s.visibleIds.length, 0) === 0 && totalCount > 0 && (
              <p className="px-1 py-1.5 text-xs text-fg-subtle">No cards match the filter.</p>
            )}
            <AddCard onCreate={onCreate} members={members} agents={agents} currentUser={currentUser} />
          </div>
          {zonesActive && <SubStateZones colName={col.name} sections={sections} />}
        </div>
      ) : (
        <Section
          {...sectionProps(sections[0])}
          fill
          overLimit={overLimit}
          footer={<AddCard onCreate={onCreate} members={members} agents={agents} currentUser={currentUser} />}
        />
      )}
    </div>
  );
}

/** One drop container: a whole plain column (fill) or a single sub-state band. */
function Section({
  id,
  label,
  count,
  fill,
  stage,
  dragging,
  overLimit,
  ids,
  allCount,
  visibleLimit,
  ticketsById,
  celebrateId,
  focusedId,
  allColumns,
  onMoveTo,
  onCardClick,
  onDone,
  footer,
}: {
  id: string;
  label?: string;
  count?: number;
  fill?: boolean;
  stage: ColumnStage;
  dragging: boolean;
  overLimit?: boolean;
  ids: string[];
  allCount: number;
  visibleLimit: number;
  ticketsById: Record<string, SerializedTicket>;
  celebrateId: string | null;
  focusedId: string | null;
  allColumns: ColumnMeta[];
  onMoveTo: (ticketId: string, columnId: string, subState?: string) => void;
  onCardClick: (id: string) => void;
  onDone?: (id: string) => void;
  footer?: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const dense = isDenseSection(ids.length, visibleLimit, COLLAPSE_SLACK);
  const [visibleCount, setVisibleCount] = React.useState(visibleLimit);
  const clampedVisibleCount = Math.min(visibleCount, Math.max(ids.length, visibleLimit));
  const sentinelRef = React.useRef<HTMLDivElement | null>(null);

  const loadMore = React.useCallback(
    () => setVisibleCount((count) => nextVisibleCount(count, ids.length, visibleLimit)),
    [ids.length, visibleLimit],
  );

  // Newer cards append at the end of the section; present them first. Dense
  // sections reveal older cards in batches per section/sub-state, not all at once.
  const shown = visibleSectionIds(ids, dense ? clampedVisibleCount : ids.length);
  const hidden = dense ? Math.max(0, ids.length - shown.length) : 0;
  const empty = ids.length === 0;

  // Stream older cards in as the bottom sentinel scrolls into view. The IO root
  // is the column's own scroll container so the pre-load margin applies where
  // the clipping actually happens; paused mid-drag to keep the list stable.
  React.useEffect(() => {
    const el = sentinelRef.current;
    if (hidden <= 0 || dragging || !el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { root: el.closest("[data-col-scroll]"), rootMargin: "0px 0px 160px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hidden, dragging, loadMore]);

  return (
    <div
      ref={setNodeRef}
      data-col-scroll={fill ? "" : undefined}
      className={cn(
        "flex flex-col gap-2 rounded-2xl border transition-colors",
        // The column's stage sets its surface: intake dashed & faded, backlog
        // quiet, active brand-lit, done softly purple-filled (see globals.css).
        fill ? "group/col min-h-0 flex-1 overflow-y-auto p-2" : "p-2",
        // Drop target highlight replaces the stage surface while hovered so the
        // primary tint always wins, whatever the stage's own colors are.
        isOver
          ? "border-primary/50 bg-primary-soft/40 ring-1 ring-primary/30"
          : fill
            ? STAGE_FILL[stage]
            : STAGE_BAND[stage],
        fill && overLimit && "ring-1 ring-danger/30",
      )}
    >
      {label && (
        <div className="flex items-center gap-1.5 px-1 pt-0.5 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
          <span className="h-1 w-1 rounded-full bg-fg-subtle/60" />
          <span dir="auto" className="truncate">{label}</span>
          <span className="ml-auto tabular-nums">{count}</span>
        </div>
      )}

      <SortableContext items={shown} strategy={verticalListSortingStrategy}>
        {shown.map((tid) => {
          const t = ticketsById[tid];
          if (!t) return null;
          return (
            <SortableTicket
              key={tid}
              ticket={t}
              celebrate={celebrateId === tid}
              focused={focusedId === tid}
              allColumns={allColumns}
              onMoveTo={onMoveTo}
              onClick={() => onCardClick(tid)}
              onDone={onDone}
            />
          );
        })}
      </SortableContext>

      {/* Older cards live below the fold: scrolling near the bottom streams the
          next batch in automatically (the sentinel), and the button stays as a
          manual/keyboard fallback. Paused during drags so the list under a held
          card never shifts. */}
      {hidden > 0 && (
        <>
          <div ref={sentinelRef} aria-hidden className="h-px shrink-0" />
          <button
            onClick={loadMore}
            className="rounded-lg px-2 py-1.5 text-start text-xs font-medium text-fg-muted hover:bg-surface-3 hover:text-fg cursor-pointer"
          >
            Show {Math.min(hidden, visibleLimit)} older
            {hidden > visibleLimit ? ` (${hidden} left)` : ""}
          </button>
        </>
      )}
      {dense && hidden === 0 && (
        <button
          onClick={() => setVisibleCount(visibleLimit)}
          className="rounded-lg px-2 py-1.5 text-start text-xs font-medium text-fg-subtle hover:bg-surface-3 hover:text-fg cursor-pointer"
        >
          Show fewer
        </button>
      )}

      {/* Plain columns show their own filter-empty message; sub-stated columns show
          one column-level message instead of repeating it per band. */}
      {empty && allCount > 0 && fill && <p className="px-1 py-1.5 text-xs text-fg-subtle">No cards match the filter.</p>}
      {empty && allCount === 0 && (
        // A plain column's zone fills its height (so it stays a full-height drop
        // target, invisible at rest); a sub-state band shows a faint bounded slot
        // at rest so it's discoverable, and both light up during a drag.
        <div
          className={cn(
            "flex items-center justify-center rounded-xl border border-dashed text-[0.6875rem] font-medium transition-colors",
            fill ? "min-h-[3rem] flex-1" : dragging ? "min-h-[2.5rem]" : "min-h-[1.5rem]",
            dragging
              ? "border-primary/40 bg-primary-soft/20 text-fg-muted"
              : fill
                ? "border-border/40 text-fg-subtle"
                : "border-border/40 text-transparent",
          )}
        >
          {dragging ? "Drop here" : fill ? "No cards yet" : null}
        </div>
      )}

      {footer}
    </div>
  );
}

/**
 * The drag-time overlay for a sub-stated column: one equal-height drop zone per
 * sub-state, covering the column's visible viewport. Dropping anywhere in a zone
 * moves the card into that column + sub-state — no scrolling past a long first
 * band to reach the second.
 */
function SubStateZones({ colName, sections }: { colName: string; sections: SectionData[] }) {
  return (
    <div
      className="absolute inset-0 z-10 flex flex-col gap-1.5 rounded-2xl bg-surface/55 p-1 backdrop-blur-[2px] animate-scale-in"
      role="group"
      aria-label={`Drop zones for ${colName}`}
    >
      {sections.map((s) => (
        <ZoneTarget key={s.key} id={zoneId(s.key)} label={s.sub ?? colName} count={s.allIds.length} />
      ))}
    </div>
  );
}

function ZoneTarget({ id, label, count }: { id: string; label: string; count: number }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      aria-label={`Drop to move to ${label}`}
      className={cn(
        "flex min-h-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-dashed px-2 transition-colors",
        isOver
          ? "border-primary bg-primary-soft/80 text-primary"
          : "border-border-strong/50 bg-surface/80 text-fg-muted",
      )}
    >
      <span dir="auto" className="max-w-full truncate text-sm font-semibold">
        {label}
      </span>
      <span className={cn("text-[0.6875rem] tabular-nums", isOver ? "text-primary" : "text-fg-subtle")}>
        {isOver ? "Release to drop here" : `${count} ${count === 1 ? "card" : "cards"}`}
      </span>
    </div>
  );
}

function SubStatesEditor({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = React.useState("");
  function add() {
    const name = text.trim().slice(0, 24);
    if (!name) return;
    if (value.some((v) => v.toLowerCase() === name.toLowerCase())) {
      setText("");
      return;
    }
    if (value.length >= 8) return;
    onChange([...value, name]);
    setText("");
  }
  return (
    <div>
      {value.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1">
          {value.map((s) => (
            <span key={s} dir="auto" className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-xs">
              {s}
              <button
                onClick={() => onChange(value.filter((x) => x !== s))}
                className="text-fg-subtle hover:text-danger cursor-pointer"
                aria-label={`Remove ${s}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1">
        <input
          dir="auto"
          aria-label="New sub-state"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={value.length ? "Add another…" : "e.g. In progress, Blocked"}
          maxLength={24}
          className="h-7 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-xs outline-none focus:border-primary"
        />
        <button
          onClick={add}
          disabled={!text.trim() || value.length >= 8}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-border hover:bg-surface-2 cursor-pointer disabled:opacity-40"
          aria-label="Add sub-state"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      <p className="mt-1 text-[0.625rem] text-fg-subtle">Each sub-state becomes its own drop zone in this column.</p>
    </div>
  );
}

export function AddColumn({ onCreate }: { onCreate: (name: string) => void }) {
  const [adding, setAdding] = React.useState(false);
  const [value, setValue] = React.useState("");
  const ref = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (adding) ref.current?.focus();
  }, [adding]);

  function submit() {
    const v = value.trim();
    if (v) onCreate(v);
    setValue("");
    setAdding(false);
  }

  if (!adding) {
    return (
      <button
        onClick={() => setAdding(true)}
        className="flex h-11 w-[15rem] shrink-0 items-center gap-1.5 rounded-2xl border border-dashed border-border px-3 text-sm text-fg-subtle transition-colors hover:border-border-strong hover:text-fg cursor-pointer"
      >
        <Plus className="h-4 w-4" /> Add column
      </button>
    );
  }

  return (
    <div className="w-[15rem] shrink-0">
      <input
        ref={ref}
        dir="auto"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            setValue("");
            setAdding(false);
          }
        }}
        onBlur={submit}
        placeholder="Column name"
        aria-label="Column name"
        className="w-full rounded-xl border border-primary bg-surface px-3 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-primary/20"
      />
    </div>
  );
}
