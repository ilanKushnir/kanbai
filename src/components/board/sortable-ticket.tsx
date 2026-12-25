"use client";

import * as React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, CornerUpRight, ArrowUpRight } from "lucide-react";
import { TicketCard } from "./ticket-card";
import { MoveMenu } from "./move-menu";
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
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: ticket.id,
    // A button may not hold other buttons, and this card holds two.
    attributes: { role: "group", roleDescription: "ticket" },
  });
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
  const moveMenu = (close: () => void) => (
    <MoveMenu
      title="Move to"
      columns={allColumns}
      at={ticket}
      onPick={(c, sub) => {
        onMoveTo(ticket.id, c.id, sub ?? undefined);
        close();
      }}
    />
  );
  return (
    <div
      ref={setNodeRef}
      id={`tk-${ticket.id}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      aria-label={ticket.title}
      {...dragListeners}
      onKeyDown={(e) => {
        if (e.key === "Enter" && own(e) && !isDragging) {
          e.preventDefault();
          onClick();
        } else dragListeners.onKeyDown?.(e);
      }}
      onContextMenu={(e) => {
        // Right-click (desktop): the card's actions at the pointer. A long press
        // on a touch screen fires this too, but there it lifts the card.
        if (!own(e)) return;
        e.preventDefault();
        if (isDragging || (e.nativeEvent as PointerEvent).pointerType === "touch") return;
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
              aria-label={`Mark “${ticket.title}” done`}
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
            {moveMenu(close)}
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
              aria-label={`Move “${ticket.title}” to another column`}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-[0.6875rem] font-medium text-fg-muted hover:bg-surface-2 cursor-pointer"
            >
              <CornerUpRight className="h-3 w-3" /> Move
            </button>
          }
        >
          {moveMenu}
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
