"use client";

import * as React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, CornerUpRight, ArrowUpRight } from "lucide-react";
import { TicketCard } from "./ticket-card";
import { Menu, MenuItem, ContextMenu } from "@/components/ui/menu";
import { cn } from "@/lib/utils";
import type { SerializedTicket } from "@/lib/serialize";
import type { ColumnMeta } from "./board-model";

export function SortableTicket({
  ticket,
  celebrate,
  focused,
  allColumns,
  onMoveTo,
  onClick,
  onDone,
}: {
  ticket: SerializedTicket;
  celebrate: boolean;
  focused: boolean;
  allColumns: ColumnMeta[];
  onMoveTo: (ticketId: string, columnId: string, subState?: string) => void;
  onClick: () => void;
  /** Quick "done" without opening the card; absent when the board has no done column. */
  onDone?: (ticketId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: ticket.id });
  // Only the card itself drags. React also sends it what happens in its buttons
  // and in its menus, though those are drawn elsewhere on the page.
  const own = (e: React.SyntheticEvent) => {
    const at = e.target as HTMLElement;
    return e.currentTarget.contains(at) && !at.closest("button");
  };
  const dragListeners = Object.fromEntries(
    Object.entries(listeners ?? {}).map(([name, start]) => [name, (e: React.SyntheticEvent) => own(e) && start(e)]),
  );
  const [menuAt, setMenuAt] = React.useState<{ x: number; y: number } | null>(null);
  const closeMenu = React.useCallback(() => setMenuAt(null), []);
  const canDone = !!onDone && !ticket.isDone;
  return (
    <div
      ref={setNodeRef}
      id={`tk-${ticket.id}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...dragListeners}
      onContextMenu={(e) => {
        // Right-click (desktop): the card's actions at the pointer.
        if (!own(e)) return;
        e.preventDefault();
        setMenuAt({ x: e.clientX, y: e.clientY });
      }}
      className={cn("group/card relative", ticket.id.startsWith("tmp-") && "animate-scale-in opacity-70")}
    >
      <TicketCard
        ticket={ticket}
        onClick={onClick}
        dragging={isDragging}
        className={focused ? "ring-2 ring-primary ring-offset-2 ring-offset-surface-2" : undefined}
        corner={
          canDone && (
            // Inside the card, top-right, with room reserved: shows on hover
            // with a pointer, always on touch screens (no hover).
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDone(ticket.id);
              }}
              aria-label="Mark done"
              title="Mark done"
              className="kb-check absolute right-2.5 top-2.5 h-5 w-5 opacity-0 transition-opacity group-hover/card:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 cursor-pointer"
            >
              <Check className="h-3 w-3" strokeWidth={3} />
            </button>
          )
        }
      />
      <ContextMenu at={menuAt} onClose={closeMenu} label={ticket.title}>
        {(close) => (
          <>
            <MenuItem
              onClick={() => {
                close();
                onClick();
              }}
            >
              <ArrowUpRight className="h-4 w-4 text-fg-subtle" /> Open
            </MenuItem>
            {canDone && (
              <MenuItem
                onClick={() => {
                  close();
                  onDone(ticket.id);
                }}
              >
                <Check className="h-4 w-4 text-fg-subtle" /> Mark done
              </MenuItem>
            )}
            <div className="my-1 h-px bg-border" />
            <MoveMenu columns={allColumns} ticket={ticket} onMoveTo={onMoveTo} close={close} />
          </>
        )}
      </ContextMenu>
      {/* "Move to" — a no-drag way to change column/sub-state on touch devices,
          where drag-and-drop is fiddly. Phones/small screens only; hidden ≥ md. */}
      <div className="mt-1 flex items-center px-0.5 md:hidden">
        <Menu
          align="end"
          className="ml-auto"
          trigger={
            <button
              type="button"
              title="Move to…"
              aria-label="Move to another column"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[0.6875rem] font-medium text-fg-muted hover:bg-surface-2 cursor-pointer"
            >
              <CornerUpRight className="h-3 w-3" /> Move
            </button>
          }
        >
          {(close) => <MoveMenu columns={allColumns} ticket={ticket} onMoveTo={onMoveTo} close={close} />}
        </Menu>
      </div>
      {celebrate && (
        <span className="pointer-events-none absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-success text-success-fg shadow-md animate-check-pop">
          <Check className="h-3.5 w-3.5" />
        </span>
      )}
    </div>
  );
}

/** Flat "Move to" menu: every column, with each sub-state as a direct destination. */
function MoveMenu({
  columns,
  ticket,
  onMoveTo,
  close,
}: {
  columns: ColumnMeta[];
  ticket: SerializedTicket;
  onMoveTo: (ticketId: string, columnId: string, subState?: string) => void;
  close: () => void;
}) {
  return (
    <div className="max-h-[60vh] min-w-[12rem] overflow-y-auto py-1">
      <div className="px-2.5 pb-1 pt-0.5 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
        Move to
      </div>
      {columns.map((c) =>
        c.subStates.length === 0 ? (
          <MenuItem
            key={c.id}
            active={c.id === ticket.columnId}
            onClick={() => {
              onMoveTo(ticket.id, c.id);
              close();
            }}
          >
            <span dir="auto">{c.name}</span>
          </MenuItem>
        ) : (
          <div key={c.id}>
            <div dir="auto" className="px-2.5 pb-0.5 pt-1.5 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
              {c.name}
            </div>
            {c.subStates.map((s) => (
              <MenuItem
                key={c.id + s}
                active={c.id === ticket.columnId && ticket.subState === s}
                onClick={() => {
                  onMoveTo(ticket.id, c.id, s);
                  close();
                }}
              >
                <span dir="auto" className="pl-1.5">{s}</span>
              </MenuItem>
            ))}
          </div>
        ),
      )}
    </div>
  );
}
