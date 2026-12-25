"use client";

import * as React from "react";
import { Plus, User } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Menu, MenuItem } from "@/components/ui/menu";
import type { AgentLite, MemberLite, NewAssignee } from "./board-model";

export function AddCard({
  onCreate,
  members,
  agents,
  currentUser,
}: {
  onCreate: (title: string, assignee?: NewAssignee | null) => void;
  members: MemberLite[];
  agents: AgentLite[];
  currentUser?: { id: string; name: string } | null;
}) {
  const [adding, setAdding] = React.useState(false);
  const [value, setValue] = React.useState("");
  // New cards land on the creator's own plate unless they pick someone else
  // (or explicitly "Unassigned"). Chosen assignee sticks across rapid
  // Enter-to-add-another entries.
  const selfAssignee: NewAssignee | null = currentUser
    ? { type: "user", id: currentUser.id, name: currentUser.name }
    : null;
  const [assignee, setAssignee] = React.useState<NewAssignee | null>(selfAssignee);
  const ref = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    if (adding) ref.current?.focus();
  }, [adding]);

  // Same rule as the ticket modal: board members are assignable, and the
  // current user always appears (solo workspaces pass no members list).
  const assignableUsers: MemberLite[] = React.useMemo(() => {
    const list = [...members];
    if (currentUser && !list.some((m) => m.id === currentUser.id)) list.unshift(currentUser);
    return list;
  }, [members, currentUser]);

  function submit(keepOpen: boolean) {
    const v = value.trim();
    if (v) onCreate(v, assignee);
    setValue("");
    if (!keepOpen) {
      setAdding(false);
      setAssignee(selfAssignee);
    } else ref.current?.focus();
  }

  function close() {
    setValue("");
    setAssignee(selfAssignee);
    setAdding(false);
  }

  if (!adding) {
    return (
      <button
        onClick={() => setAdding(true)}
        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-fg-subtle hover:bg-surface-3 hover:text-fg transition-colors cursor-pointer"
      >
        <Plus className="h-4 w-4" />
        Add card
      </button>
    );
  }

  return (
    <div
      className="rounded-xl border border-border bg-surface p-2 shadow-card"
      // Save/close only when focus leaves the whole composer. The assignee
      // picker belongs to it too, though its menu renders in a body portal.
      onBlur={(e) => {
        const to = e.relatedTarget;
        if (!e.currentTarget.contains(e.target) || e.currentTarget.contains(to) || to?.closest("[role=menu]")) return;
        submit(false);
      }}
    >
      <textarea
        ref={ref}
        dir="auto"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit(true); // save and keep adding for rapid capture
          }
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
        }}
        rows={2}
        placeholder="What needs doing?  (Enter to add another)"
        className="w-full resize-none bg-transparent text-sm outline-none placeholder:text-fg-subtle"
      />
      {/* preventDefault on mousedown keeps the textarea focused while picking. */}
      <div className="mt-1 flex items-center" onMouseDown={(e) => e.preventDefault()}>
        <Menu
          trigger={
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-xs font-medium text-fg-muted hover:bg-surface-2 cursor-pointer"
              aria-label={`Assign the new card, now ${assignee?.name ?? "unassigned"}`}
            >
              {assignee ? (
                <>
                  <Avatar
                    name={assignee.name}
                    color={assignee.type === "agent" ? assignee.color : undefined}
                    isAgent={assignee.type === "agent"}
                    size={14}
                  />
                  <span className="max-w-[8rem] truncate">{assignee.name}</span>
                </>
              ) : (
                <>
                  <User className="h-3.5 w-3.5" />
                  Assign
                </>
              )}
            </button>
          }
          contentClassName="max-h-64 overflow-y-auto"
        >
          {(closeMenu) => (
            <>
              <MenuItem
                active={!assignee}
                onClick={() => {
                  closeMenu();
                  setAssignee(null);
                }}
              >
                Unassigned
              </MenuItem>
              {assignableUsers.map((m) => (
                <MenuItem
                  key={m.id}
                  active={assignee?.type === "user" && assignee.id === m.id}
                  onClick={() => {
                    closeMenu();
                    setAssignee({ type: "user", id: m.id, name: m.name });
                  }}
                >
                  <Avatar name={m.name} src={m.avatarUrl} color={m.avatarColor ?? undefined} size={16} />
                  {m.name}
                  {m.id === currentUser?.id && <span className="text-[0.625rem] text-fg-subtle">you</span>}
                </MenuItem>
              ))}
              {agents.map((a) => (
                <MenuItem
                  key={a.id}
                  active={assignee?.type === "agent" && assignee.id === a.id}
                  onClick={() => {
                    closeMenu();
                    setAssignee({ type: "agent", id: a.id, name: a.name, color: a.color, kind: a.kind });
                  }}
                >
                  <Avatar name={a.name} color={a.color} isAgent size={16} />
                  {a.name}
                </MenuItem>
              ))}
            </>
          )}
        </Menu>
      </div>
    </div>
  );
}
