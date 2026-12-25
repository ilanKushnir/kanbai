"use client";

import * as React from "react";
import { Check, UserRound, UserRoundCheck } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Menu, MenuItem } from "@/components/ui/menu";
import type { TodayBoard, TodayTicket } from "@/lib/today-model";

// ── Assigning ────────────────────────────────────────────────────────────────

type Person = NonNullable<TodayBoard["people"]>[number];

/** "Take it" first, then everyone the board can be handed to, then "Unassign". */
export function PeopleOptions({
  ticket,
  people,
  meId,
  onAssign,
  close,
  skipMe,
}: {
  ticket: TodayTicket;
  people: Person[] | undefined;
  meId: string;
  onAssign: (userIds: string[]) => void;
  close: () => void;
  /** The row menu has its own "Take it" — list only the others. */
  skipMe?: boolean;
}) {
  const current = ticket.assignees ?? [];
  const has = (id: string) => current.some((a) => a.type === "user" && a.id === id);
  const pick = (ids: string[]) => {
    onAssign(ids);
    close();
  };
  const others = (people ?? []).filter((p) => p.id !== meId);
  return (
    <>
      {!skipMe && !has(meId) && (
        <MenuItem onClick={() => pick([meId])}>
          <UserRoundCheck className="h-4 w-4 text-fg-subtle" /> <span className="flex-1">Take it</span>
        </MenuItem>
      )}
      {others.map((p) => (
        <MenuItem key={p.id} active={has(p.id)} onClick={() => pick([p.id])}>
          <Avatar name={p.name} src={p.avatarUrl} color={p.avatarColor ?? undefined} size={18} />
          <span className="flex-1 truncate" dir="auto">{p.name}</span>
          {has(p.id) && <Check className="h-3.5 w-3.5" />}
        </MenuItem>
      ))}
      {!skipMe && current.length > 0 && (
        <MenuItem onClick={() => pick([])}>
          <UserRound className="h-4 w-4 text-fg-subtle" /> <span className="flex-1">Unassign</span>
        </MenuItem>
      )}
    </>
  );
}

export function AssignMenu({
  children,
  align = "start",
  ...props
}: {
  children: React.ReactElement;
  align?: "start" | "end";
  ticket: TodayTicket;
  people: Person[] | undefined;
  meId: string;
  onAssign: (userIds: string[]) => void;
}) {
  return (
    <Menu trigger={children} align={align} contentClassName="w-56">
      {(close) => (
        <>
          {(props.people?.length ?? 0) > 1 && (
            <div className="px-2.5 pt-1.5 pb-1 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">Who&apos;s on it?</div>
          )}
          <PeopleOptions {...props} close={close} />
        </>
      )}
    </Menu>
  );
}
