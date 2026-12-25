"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Trash2,
  Flag,
  CalendarClock,
  Tag,
  Columns3,
  CornerDownLeft,
  X,
  NotebookPen,
  Check,
  CircleCheck,
  ListChecks,
  Plus,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Menu, MenuItem } from "@/components/ui/menu";
import { DescriptionView, MarkdownEditor } from "@/components/ui/description";
import { toggleTask } from "@/components/ui/markdown";
import { isHtmlDescription } from "@/lib/description";
import { RichEditor } from "@/components/ui/rich-editor";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { PRIORITIES, PRIORITY_META } from "@/lib/constants";
import { priorityMeta, dueMeta, completionMeta, assigneeLabel } from "@/lib/display";
import { timeAgo, cn } from "@/lib/utils";
import type { SerializedTicket } from "@/lib/serialize";
import { useCompleteGuard } from "@/components/today/subtasks";

type ColumnMeta = { id: string; name: string; isDone: boolean; subStates: string[] };
type LabelLite = { id: string; name: string; color: string };
type AgentLite = { id: string; name: string; color: string; kind: string };
type MemberLite = { id: string; name: string; avatarUrl?: string | null; avatarColor?: string | null };

/** Comments typed but not sent, by ticket: closing the ticket keeps them. */
const commentDrafts = new Map<string, string>();

export function TicketModal({
  ticket,
  columns,
  labels,
  agents,
  members = [],
  currentUser,
  onClose,
  onUpdated,
  onDeleted,
  onMoveToDone,
  onDoneComplete,
}: {
  ticket: SerializedTicket;
  columns: ColumnMeta[];
  labels: LabelLite[];
  agents: AgentLite[];
  /** Everyone who can see this board (managers + shared members) — assignable. */
  members?: MemberLite[];
  currentUser?: { id: string; name: string } | null;
  onClose: () => void;
  onUpdated: (t: SerializedTicket) => void;
  onDeleted: (id: string) => void;
  onMoveToDone?: (opts: { completeSubtasks: boolean }) => Promise<SerializedTicket>;
  onDoneComplete?: (result: { ticket: SerializedTicket; previous: { columnId: string; subState: string | null } }) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [t, setT] = React.useState(ticket);
  const [title, setTitle] = React.useState(ticket.title);
  const [desc, setDesc] = React.useState(ticket.description);
  const [editingDesc, setEditingDesc] = React.useState(false);
  const [comment, setComment] = React.useState(() => commentDrafts.get(ticket.id) ?? "");
  const [saving, setSaving] = React.useState(false);
  const [doneClosing, setDoneClosing] = React.useState(false);
  // Finishing with open subtasks asks first (Mark done, or picking a done column).
  const guard = useCompleteGuard();

  async function moveToColumn(c: ColumnMeta, subState: string | null) {
    if (c.id === t.columnId && t.subState === subState) return;
    let completeSubtasks = false;
    if (c.isDone && !isDone) {
      const choice = await guard.confirm(t.title, t.subtasks);
      if (!choice) return;
      completeSubtasks = choice === "all";
    }
    patch({ columnId: c.id, subState, ...(completeSubtasks ? { completeSubtasks } : {}) });
  }
  const doneCloseTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // The description as typed so far, while its editor is open.
  const descDraft = React.useRef<string | null>(null);
  // The latest ticket, for a request that finishes after another one changed it.
  const latest = React.useRef(ticket);

  React.useEffect(() => {
    return () => {
      if (doneCloseTimer.current) clearTimeout(doneCloseTimer.current);
    };
  }, []);

  function apply(next: SerializedTicket) {
    latest.current = next;
    setT(next);
    onUpdated(next);
  }

  async function patch(partial: Record<string, unknown>) {
    setSaving(true);
    try {
      const { ticket: next } = await api<{ ticket: SerializedTicket }>(`/api/tickets/${t.id}`, {
        method: "PATCH",
        body: partial,
      });
      apply(next);
    } catch (e) {
      toast({ title: "Couldn't save", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  function writeComment(text: string) {
    setComment(text);
    if (text.trim()) commentDrafts.set(t.id, text);
    else commentDrafts.delete(t.id);
  }

  async function addComment() {
    const body = comment.trim();
    if (!body) return;
    writeComment("");
    try {
      const { comment: c } = await api<{ comment: SerializedTicket["comments"][number] }>(
        `/api/tickets/${t.id}/comments`,
        { body: { body } },
      );
      const now = latest.current;
      apply({ ...now, comments: [...now.comments, c], commentCount: now.commentCount + 1 });
    } catch (e) {
      writeComment(body); // nothing typed is lost
      toast({ title: "Couldn't comment", description: e instanceof Error ? e.message : undefined, variant: "error" });
    }
  }

  async function remove() {
    setSaving(true);
    try {
      await api(`/api/tickets/${t.id}`, { method: "DELETE" });
      onDeleted(t.id);
      toast({
        title: "Ticket deleted",
        description: t.title.slice(0, 80),
        actionLabel: "Undo",
        duration: 8000,
        onAction: () => void restore(),
      });
    } catch (e) {
      toast({ title: "Couldn't delete", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function restore() {
    try {
      await api("/api/trash", { body: { action: "restore", type: "ticket", id: t.id } });
      router.refresh();
    } catch (e) {
      toast({ title: "Couldn't undo", description: e instanceof Error ? e.message : undefined, variant: "error" });
    }
  }

  function setDueIn(days: number) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(12, 0, 0, 0);
    patch({ dueDate: d.toISOString() });
  }

  async function moveToDone() {
    if (!onMoveToDone || !doneColumn || isDone || doneClosing) return;
    const previous = { columnId: t.columnId, subState: t.subState };
    const choice = await guard.confirm(t.title, t.subtasks);
    if (!choice) return;
    setSaving(true);
    try {
      const next = await onMoveToDone({ completeSubtasks: choice === "all" });
      apply(next);
      setDoneClosing(true);
      doneCloseTimer.current = setTimeout(() => {
        onClose();
        onDoneComplete?.({ ticket: next, previous });
      }, 720);
    } catch (e) {
      toast({ title: "Couldn't mark done", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  function handleClose() {
    // Save an unfinished title or description, so closing with Escape or a tap
    // on the backdrop doesn't throw it away.
    const trimmed = title.trim();
    const draft = editingDesc ? descDraft.current?.trim() : undefined;
    const unsaved = {
      ...(trimmed && trimmed !== t.title ? { title: trimmed } : {}),
      ...(draft !== undefined && draft !== t.description ? { description: draft } : {}),
    };
    if (Object.keys(unsaved).length) void patch(unsaved);
    onClose();
  }

  const column = columns.find((c) => c.id === t.columnId);
  const doneColumn = columns.find((c) => c.isDone);
  const isDone = Boolean(column?.isDone);
  const pr = priorityMeta(t.priority);
  // Done tickets show their completion date — the due chip goes quiet so a
  // finished ticket never reads "overdue".
  const due = isDone ? null : dueMeta(t.dueDate);
  const completed = isDone ? completionMeta(t.completedAt) : null;
  const dueValue = t.dueDate ? t.dueDate.slice(0, 10) : "";

  const labelIds = new Set(t.labels.map((l) => l.id));
  function toggleLabel(id: string) {
    const next = new Set(labelIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    patch({ labelIds: [...next] });
  }

  // Assignable humans: everyone the board is shared with; make sure the
  // current user always appears (solo workspaces pass no members list).
  const assignableUsers: MemberLite[] = React.useMemo(() => {
    const list = [...members];
    if (currentUser && !list.some((m) => m.id === currentUser.id)) list.unshift(currentUser);
    return list;
  }, [members, currentUser]);

  return (
    <>
    <Modal open onClose={handleClose} size="lg" hideClose label={t.title} className={cn(doneClosing && "kb-ticket-modal-done-close")}>
      {doneClosing && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[inherit] bg-surface/70 backdrop-blur-[1px] animate-fade-in">
          <div className="grid place-items-center gap-2 rounded-2xl border border-success/30 bg-success-soft px-5 py-4 text-success shadow-lg">
            <CircleCheck className="h-9 w-9 animate-check-pop" />
            <div className="text-sm font-semibold">Done</div>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-1.5">
        <Menu
          trigger={
            <button className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1 text-xs font-medium text-fg-muted hover:bg-surface-3 cursor-pointer">
              <Columns3 className="h-3.5 w-3.5" />
              {column?.name ?? "Column"}
              {t.subState ? ` · ${t.subState}` : ""}
            </button>
          }
        >
          {(close) => (
            <div className="max-h-[60vh] min-w-[11rem] overflow-y-auto py-1">
              {columns.map((c) =>
                c.subStates.length === 0 ? (
                  <MenuItem
                    key={c.id}
                    active={c.id === t.columnId}
                    onClick={() => {
                      close();
                      void moveToColumn(c, null);
                    }}
                  >
                    {c.name}
                  </MenuItem>
                ) : (
                  <div key={c.id}>
                    <div className="px-2.5 pb-0.5 pt-1.5 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
                      {c.name}
                    </div>
                    {c.subStates.map((s) => (
                      <MenuItem
                        key={c.id + s}
                        active={c.id === t.columnId && t.subState === s}
                        onClick={() => {
                          close();
                          void moveToColumn(c, s);
                        }}
                      >
                        <span className="pl-1.5">{s}</span>
                      </MenuItem>
                    ))}
                  </div>
                ),
              )}
            </div>
          )}
        </Menu>
          {onMoveToDone && (
            <button
              onClick={moveToDone}
              disabled={!doneColumn || isDone || saving}
              title={!doneColumn ? "No done column configured" : isDone ? "Already in the done column" : `Move to ${doneColumn.name}`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
                isDone
                  ? "bg-success-soft text-success cursor-default"
                  : doneColumn
                    ? "bg-success text-success-fg shadow-sm hover:bg-success/90 cursor-pointer"
                    : "bg-surface-2 text-fg-subtle cursor-not-allowed opacity-60",
              )}
            >
              <CircleCheck className="h-3.5 w-3.5" />
              {isDone ? "Done" : "Mark done"}
            </button>
          )}
          {t.number != null && (
            <span className="text-xs font-medium text-fg-subtle">#{t.number}</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {saving && <span className="text-[0.6875rem] text-fg-subtle">Saving…</span>}
          <button
            onClick={remove}
            className="grid h-9 w-9 place-items-center rounded-lg text-fg-subtle hover:bg-danger-soft hover:text-danger transition-colors cursor-pointer"
            aria-label="Delete ticket"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            onClick={handleClose}
            className="grid h-9 w-9 place-items-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
      </div>

      {/* Title — dir="auto" keeps RTL-first titles (Hebrew/Arabic) reading correctly while editing */}
      <textarea
        dir="auto"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => title.trim() && title !== t.title && patch({ title: title.trim() })}
        rows={1}
        className="w-full resize-none bg-transparent text-xl font-semibold tracking-tight outline-none placeholder:text-fg-subtle"
        placeholder="Ticket title"
        aria-label="Ticket title"
      />

      {t.sourceNoteId && (
        <div className="mt-1 inline-flex items-center gap-1.5 text-xs text-fg-subtle">
          <NotebookPen className="h-3.5 w-3.5" /> Sorted from a captured note
        </div>
      )}

      {/* Meta row */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {completed && (
          <Badge tone={completed.tone}>
            <CircleCheck className="h-3 w-3" />
            {completed.label}
          </Badge>
        )}
        {/* Priority */}
        <Menu
          trigger={
            <button className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-surface-2 cursor-pointer">
              <Flag className="h-3.5 w-3.5" style={{ color: pr.color }} />
              {pr.label}
            </button>
          }
        >
          {(close) =>
            PRIORITIES.map((p) => (
              <MenuItem
                key={p}
                active={p === t.priority}
                onClick={() => {
                  close();
                  patch({ priority: p });
                }}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: PRIORITY_META[p].color }} />
                {PRIORITY_META[p].label}
              </MenuItem>
            ))
          }
        </Menu>

        {/* Due date */}
        <Menu
          kind="dialog"
          label="Due date"
          trigger={
            <button
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-surface-2 cursor-pointer",
                due?.tone === "rose" ? "border-danger/40 text-danger" : "border-border",
              )}
            >
              <CalendarClock className="h-3.5 w-3.5 text-fg-muted" />
              {due ? due.label : <span className="text-fg-muted">Due date</span>}
            </button>
          }
        >
          {(close) => (
            <>
              <MenuItem onClick={() => { close(); setDueIn(0); }}>Today</MenuItem>
              <MenuItem onClick={() => { close(); setDueIn(1); }}>Tomorrow</MenuItem>
              <MenuItem onClick={() => { close(); setDueIn(7); }}>In a week</MenuItem>
              <div className="px-1.5 py-1.5">
                <input
                  type="date"
                  aria-label="Another date"
                  value={dueValue}
                  onChange={(e) => {
                    patch({ dueDate: e.target.value ? new Date(e.target.value + "T12:00:00").toISOString() : null });
                    close();
                  }}
                  className="w-full rounded-md border border-border bg-surface px-2 py-1 text-xs outline-none [color-scheme:light] dark:[color-scheme:dark]"
                />
              </div>
              {t.dueDate && (
                <MenuItem className="text-danger hover:bg-danger-soft" onClick={() => { close(); patch({ dueDate: null }); }}>
                  Clear due date
                </MenuItem>
              )}
            </>
          )}
        </Menu>

        {/* Assignee — humans multi-select (toggle, menu stays open); agents stay
            single-select since a ticket holds at most one agent. */}
        <Menu
          trigger={
            <button className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-surface-2 cursor-pointer">
              {t.assignee ? (
                <>
                  <span className="flex items-center -space-x-1">
                    {(t.assignees.length ? t.assignees : [t.assignee]).slice(0, 3).map((a) => (
                      <Avatar
                        key={a.id}
                        name={a.name}
                        color={a.color}
                        src={a.type === "user" ? a.avatarUrl : undefined}
                        isAgent={a.type === "agent"}
                        size={16}
                        title={assigneeLabel(a)}
                      />
                    ))}
                  </span>
                  {t.assignee.name}
                  {t.assignees.length > 1 && (
                    <span className="text-fg-subtle">+{t.assignees.length - 1}</span>
                  )}
                  {/* Owner context for user-owned agents ("Hermes · Yuval"): anyone
                      can see whose agent holds the ticket, only the owner assigns. */}
                  {t.assignee.type === "agent" && t.assignee.ownerName && (
                    <span className="text-fg-subtle">· {t.assignee.ownerName}</span>
                  )}
                </>
              ) : (
                <span className="text-fg-muted">Assign</span>
              )}
            </button>
          }
        >
          {(close) => (
            <>
              <MenuItem
                active={!t.assignee}
                onClick={() => {
                  close();
                  patch({ assigneeType: null });
                }}
              >
                Unassigned
              </MenuItem>
              {assignableUsers.map((m) => {
                const userIds =
                  t.assignee?.type === "user"
                    ? (t.assignees.length ? t.assignees : [t.assignee]).map((a) => a.id)
                    : [];
                const on = userIds.includes(m.id);
                return (
                  <MenuItem
                    key={m.id}
                    active={on}
                    onClick={() => {
                      const next = on ? userIds.filter((id) => id !== m.id) : [...userIds, m.id];
                      if (!next.length) close();
                      patch(next.length ? { assigneeType: "user", assigneeUserIds: next } : { assigneeType: null });
                    }}
                  >
                    <Avatar name={m.name} src={m.avatarUrl} color={m.avatarColor ?? undefined} size={16} />
                    {m.name}
                    {m.id === currentUser?.id && <span className="text-[0.625rem] text-fg-subtle">you</span>}
                    {on && <Check className="ml-auto h-3.5 w-3.5" />}
                  </MenuItem>
                );
              })}
              {agents.map((a) => (
                <MenuItem
                  key={a.id}
                  active={t.assignee?.type === "agent" && t.assignee.id === a.id}
                  onClick={() => {
                    close();
                    patch({ assigneeType: "agent", assigneeAgentId: a.id });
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

      {/* Labels */}
      {labels.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-fg-muted">
            <Tag className="h-3.5 w-3.5" /> Labels
          </div>
          <div className="flex flex-wrap gap-1.5">
            {labels.map((l) => {
              const on = labelIds.has(l.id);
              return (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleLabel(l.id)}
                  className={cn("transition-opacity cursor-pointer", on ? "opacity-100" : "opacity-45 hover:opacity-80")}
                >
                  <Badge tone={l.color} dot>
                    {l.name}
                    {on && <Check className="h-3 w-3" />}
                  </Badge>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Description */}
      <div className="mt-4">
        <div className="mb-1.5 text-xs font-medium text-fg-muted">Description</div>
        {editingDesc ? (
          // Older rich-HTML descriptions keep the visual editor; everything else is Markdown.
          isHtmlDescription(desc) ? (
            <RichEditor
              value={desc}
              onSave={(html) => {
                setEditingDesc(false);
                if (html !== t.description) patch({ description: html });
              }}
              onCancel={() => setEditingDesc(false)}
            />
          ) : (
            <MarkdownEditor
              value={desc}
              onDraft={(md) => {
                descDraft.current = md;
              }}
              onSave={(md) => {
                setEditingDesc(false);
                if (md !== t.description) patch({ description: md });
              }}
              onCancel={() => setEditingDesc(false)}
            />
          )
        ) : t.description ? (
          <div
            className="cursor-text rounded-xl border border-transparent px-3 py-2 text-sm transition-colors hover:border-border hover:bg-surface-2/40"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a, button, input")) return;
              setDesc(t.description);
              setEditingDesc(true);
            }}
          >
            <DescriptionView value={t.description} onToggleCheckbox={(i) => patch({ description: toggleTask(t.description, i) })} />
          </div>
        ) : (
          <button
            onClick={() => {
              setDesc("");
              setEditingDesc(true);
            }}
            className="w-full rounded-xl border border-dashed border-border px-3 py-3 text-left text-sm text-fg-subtle transition-colors hover:border-primary hover:text-fg-muted cursor-text"
          >
            Add a description…
          </button>
        )}
      </div>

      {/* Subtasks */}
      <SubtasksSection ticket={t} onTicket={apply} />

      {/* Comments / activity */}
      <div className="mt-5">
        <div className="mb-2 text-xs font-medium text-fg-muted">
          Comments {t.comments.length > 0 && `(${t.comments.length})`}
        </div>
        <div className="space-y-3">
          {t.comments.map((c) => (
            <div key={c.id} className="flex gap-2.5">
              <Avatar name={c.authorName} isAgent={c.authorType === "agent"} size={26} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs font-semibold">{c.authorName}</span>
                  {c.authorType === "agent" && <Badge tone="iris">agent</Badge>}
                  <span suppressHydrationWarning className="text-[0.6875rem] text-fg-subtle">
                    {timeAgo(c.createdAt)}
                  </span>
                </div>
                <p dir="auto" className="mt-0.5 whitespace-pre-wrap text-sm text-fg leading-relaxed">{c.body}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex items-end gap-2">
          <textarea
            dir="auto"
            value={comment}
            onChange={(e) => writeComment(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                addComment();
              }
            }}
            rows={1}
            placeholder="Write a comment…"
            aria-label="Write a comment"
            className="min-h-9.5 flex-1 resize-none rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          <Button variant="primary" size="icon" onClick={addComment} disabled={!comment.trim()} aria-label="Send comment">
            <CornerDownLeft className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </Modal>
    {guard.dialog}
    </>
  );
}

function SubtasksSection({
  ticket: t,
  onTicket,
}: {
  ticket: SerializedTicket;
  onTicket: (next: SerializedTicket) => void;
}) {
  const { toast } = useToast();
  const [newTitle, setNewTitle] = React.useState("");
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editTitle, setEditTitle] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const subtasks = t.subtasks;
  const done = subtasks.filter((s) => s.completed).length;

  async function call(path: string, options?: { method?: string; body?: unknown }) {
    setBusy(true);
    try {
      const { ticket: next } = await api<{ ticket: SerializedTicket }>(path, options);
      onTicket(next);
    } catch (e) {
      toast({ title: "Couldn't update subtasks", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const title = newTitle.trim();
    if (!title || busy) return;
    setNewTitle("");
    await call(`/api/tickets/${t.id}/subtasks`, { body: { title } });
  }

  function toggle(id: string, completed: boolean) {
    void call(`/api/tickets/${t.id}/subtasks/${id}`, { method: "PATCH", body: { completed } });
  }

  function saveTitle(id: string) {
    const title = editTitle.trim();
    setEditingId(null);
    const current = subtasks.find((s) => s.id === id);
    if (!title || !current || title === current.title) return;
    void call(`/api/tickets/${t.id}/subtasks/${id}`, { method: "PATCH", body: { title } });
  }

  function remove(id: string) {
    void call(`/api/tickets/${t.id}/subtasks/${id}`, { method: "DELETE" });
  }

  function move(id: string, dir: -1 | 1) {
    const ids = subtasks.map((s) => s.id);
    const from = ids.indexOf(id);
    const to = from + dir;
    if (from === -1 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    void call(`/api/tickets/${t.id}/subtasks/reorder`, { body: { orderedIds: ids } });
  }

  return (
    <div className="mt-4">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-fg-muted">
        <ListChecks className="h-3.5 w-3.5" /> Subtasks
        {subtasks.length > 0 && (
          <span className="text-fg-subtle">
            {done}/{subtasks.length}
          </span>
        )}
      </div>

      {subtasks.length > 0 && (
        <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full bg-success transition-all"
            style={{ width: `${Math.round((done / subtasks.length) * 100)}%` }}
          />
        </div>
      )}

      <div className="space-y-1">
        {subtasks.map((s, i) => (
          <div
            key={s.id}
            dir="auto"
            className="group flex items-center gap-2 rounded-lg border border-transparent px-1.5 py-1 transition-colors hover:border-border hover:bg-surface-2/40"
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={s.completed}
              onClick={() => toggle(s.id, !s.completed)}
              disabled={busy}
              aria-label={s.title}
              className={cn(
                "grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors cursor-pointer",
                s.completed
                  ? "border-success bg-success text-success-fg"
                  : "border-border hover:border-success",
              )}
            >
              {s.completed && <Check className="h-3.5 w-3.5" />}
            </button>

            {editingId === s.id ? (
              <input
                dir="auto"
                autoFocus
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                onBlur={() => saveTitle(s.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveTitle(s.id);
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setEditingId(null);
                  }
                }}
                className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-0.5 text-sm outline-none focus:border-primary"
              />
            ) : (
              <button
                dir="auto"
                onClick={() => {
                  setEditingId(s.id);
                  setEditTitle(s.title);
                }}
                className={cn(
                  "min-w-0 flex-1 truncate text-start text-sm cursor-text",
                  s.completed ? "text-fg-subtle line-through" : "text-fg",
                )}
              >
                {s.title}
              </button>
            )}

            <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              <button
                onClick={() => move(s.id, -1)}
                disabled={busy || i === 0}
                aria-label={`Move “${s.title}” up`}
                className="grid h-7 w-7 place-items-center rounded-md text-fg-subtle hover:bg-surface-2 hover:text-fg disabled:opacity-30 cursor-pointer"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => move(s.id, 1)}
                disabled={busy || i === subtasks.length - 1}
                aria-label={`Move “${s.title}” down`}
                className="grid h-7 w-7 place-items-center rounded-md text-fg-subtle hover:bg-surface-2 hover:text-fg disabled:opacity-30 cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => remove(s.id)}
                disabled={busy}
                aria-label={`Delete “${s.title}”`}
                className="grid h-7 w-7 place-items-center rounded-md text-fg-subtle hover:bg-danger-soft hover:text-danger cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-1.5 flex items-center gap-2">
        <input
          dir="auto"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="Add a subtask…"
          aria-label="Add a subtask"
          className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm outline-none placeholder:text-fg-subtle focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <Button variant="secondary" size="icon" onClick={add} disabled={!newTitle.trim() || busy} aria-label="Add subtask">
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
