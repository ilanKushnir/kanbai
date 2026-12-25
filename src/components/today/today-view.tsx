"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useMounted } from "@/components/ui/layer";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { type Priority } from "@/lib/constants";
import { ymd, addDays, startOfDay, parseYmd, dueFromDay } from "@/lib/notes-schedule";
import { parseQuickAdd } from "@/lib/quick-add";
import { buildToday, type TaskItem, type TodayAssignee, type TodayNote, type TodayTicket, type TodaySection, type SectionKey, type TodayBoard } from "@/lib/today-model";
import type { SerializedTicket } from "@/lib/serialize";
import * as sync from "@/lib/offline/sync-store";
import { clientId, toTodayTicket, type TodayData } from "@/lib/offline/today-sync";
import { useFocus } from "@/components/focus-mode";
import { FocusList } from "./focus-list";
import { useCompleteGuard } from "./subtasks";
import { enqueueSubtaskEdit } from "@/lib/offline/subtask-edits";
import { moveToPart, nextPlan, partOfDay, type DayPart, type DayPlans, type PlanEntry } from "@/lib/day-plan";
import { ArrangeList, SplitToggle, useDaySplit, type ArrangeKey } from "./day-arrange";
import { Row } from "./task-row";
import { QuickAdd } from "./quick-add";
import { OthersShelf, Section } from "./today-section";

const SERVER_SYNC_SNAPSHOT: sync.SyncSnapshot = { status: { online: true, syncing: false, pending: 0, authNeeded: false, baseAt: null, stale: false, syncedAt: 0 }, data: null };
const getServerSyncSnapshot = () => SERVER_SYNC_SNAPSHOT;

type Props = {
  /** Offline-sync partition (user + workspace); see lib/offline. */
  syncScope: string;
  tickets: TodayTicket[];
  notes: TodayNote[];
  boards: TodayBoard[];
  /** How the viewer arranged today and tomorrow. */
  plans: DayPlans;
  dictationLanguage: string;
  focusId?: string | null;
  compose?: boolean;
  /** Server "now" (ISO) for the first render; the client takes over after mount. */
  initialNow: string;
  /** For the focus greeting. */
  userName?: string | null;
  /** The viewer: Today is their work plus the unclaimed; the rest waits on a shelf. */
  meId?: string | null;
};

const SECTION_DEFAULT_OPEN: Record<SectionKey, boolean> = {
  overdue: true,
  today: true,
  tomorrow: true,
  week: true,
  later: false,
  inbox: true,
  done: false,
};

export function TodayView({ syncScope, tickets: initialTickets, notes: initialNotes, boards: initialBoards, plans: initialPlans, dictationLanguage, focusId, compose, initialNow, userName, meId }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = React.useState<Record<SectionKey, boolean>>(SECTION_DEFAULT_OPEN);
  const [othersOpen, setOthersOpen] = React.useState(false);
  // The server's clock until mounted, so both renders agree; then this device's.
  const [clock, setNow] = React.useState(() => new Date());
  const serverNow = React.useMemo(() => new Date(initialNow), [initialNow]);
  const now = useMounted() ? clock : serverNow;

  // Offline-first: the list is the synced store (last server state + queued
  // edits, persisted on this device). The server render seeds it; a render
  // older than what the device holds (served from the offline cache) loses.
  const server = React.useMemo<TodayData>(
    () => ({ tickets: initialTickets, notes: initialNotes, boards: initialBoards, plans: initialPlans }),
    [initialTickets, initialNotes, initialBoards, initialPlans],
  );
  React.useLayoutEffect(() => {
    sync.ingestServer(syncScope, server, Date.parse(initialNow));
  }, [syncScope, server, initialNow]);
  const snap = React.useSyncExternalStore(sync.subscribe, sync.getSnapshot, getServerSyncSnapshot);
  const data = snap.data ?? server;
  const { tickets, notes, boards, plans } = data;

  // Pull fresh server state once the outbox drains, when the network returns
  // to a stale page, and after a rejected edit. Never while offline: a failed
  // RSC fetch makes Next fall back to a full page load.
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const refreshSoon = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        if (sync.getSnapshot().status.online) router.refresh();
      }, 400);
    };
    const off = sync.onSyncEvent((e) => {
      if (e.type === "rejected") {
        toast({ title: "Couldn't sync a change", description: e.message, variant: "error" });
      }
      refreshSoon();
    });
    return () => {
      off();
      if (t) clearTimeout(t);
    };
  }, [router, toast]);

  // Roll the day over at midnight without a reload.
  React.useEffect(() => {
    const tick = () => setNow(new Date());
    const msToMidnight = addDays(startOfDay(new Date()), 1).getTime() - Date.now() + 500;
    const t = setTimeout(tick, msToMidnight);
    const onVis = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [now]);

  const model = React.useMemo(() => buildToday({ tickets, notes, now, meId, plans }), [tickets, notes, now, meId, plans]);
  const todayYmd = model.todayYmd;

  // ── mutations: every edit is a queued op (see lib/offline) ───────────────

  const patchNote = (id: string, body: Record<string, unknown>, optimistic: Partial<TodayNote>) =>
    sync.enqueue({ kind: "note.patch", id, body, optimistic });

  const patchTicket = (id: string, body: Record<string, unknown>, optimistic: Partial<TodayTicket>) =>
    sync.enqueue({ kind: "ticket.patch", id, body, optimistic });

  const moveTicket = (t: TodayTicket, columnId: string, subState: string | null, optimistic: Partial<TodayTicket>) =>
    sync.enqueue({
      kind: "ticket.move",
      id: t.id,
      body: { columnId, position: 0, subState, ...(optimistic.subtasks ? { completeSubtasks: true } : {}) },
      optimistic,
    });

  const editSubtasks = enqueueSubtaskEdit;

  // ── arranging Today and Tomorrow ─────────────────────────────────────────
  const split = useDaySplit();
  const nowPart = partOfDay(now);

  /** Store a section's new order (keeping the places of rows not on screen). */
  function arrange(section: TodaySection, entries: PlanEntry[]) {
    if (!section.day) return;
    sync.enqueue({ kind: "dayplan.set", day: section.day, items: nextPlan(entries, plans?.[section.day]) });
  }

  function setPart(section: TodaySection, item: TaskItem, part: DayPart | null) {
    const entries = section.items.map((it) => ({ id: it.id, part: it.part ?? null }));
    arrange(section, moveToPart(entries, item.id, part));
  }

  const guard = useCompleteGuard();

  function toggleDone(item: TaskItem, opts: { completeSubtasks?: boolean } = {}) {
    if (item.kind === "note") {
      const n = item.note;
      const wasDone = n.doneOn != null;
      const before = n.subtasks ?? [];
      const tick = !wasDone && opts.completeSubtasks && before.some((s) => !s.completed);
      if (tick) {
        const all = before.map((s) => ({ ...s, completed: true }));
        patchNote(n.id, { doneOn: todayYmd, completeSubtasks: true }, { doneOn: todayYmd, subtasks: all });
      } else {
        patchNote(n.id, { doneOn: wasDone ? null : todayYmd }, { doneOn: wasDone ? null : todayYmd });
      }
      if (!wasDone) {
        toast({
          title: "Done",
          description: n.body.split("\n")[0].slice(0, 80),
          variant: "success",
          actionLabel: "Undo",
          duration: 6000,
          onAction: () =>
            tick ? patchNote(n.id, { doneOn: null, subtasks: before }, { doneOn: null, subtasks: before }) : patchNote(n.id, { doneOn: null }, { doneOn: null }),
        });
      }
      return;
    }
    const t = item.ticket;
    if (t.isDone) {
      // Un-complete: back to the first non-done column of its board.
      const b = boards.find((x) => x.id === t.board.id);
      const target = b?.columns.find((c) => !c.isDone);
      if (!target) return;
      moveTicket(t, target.id, null, { isDone: false, completedAt: null, columnId: target.id, columnName: target.name });
      return;
    }
    if (!t.board.doneColumnId) {
      toast({ title: "This board has no Done column", description: "Add one in the board settings.", variant: "error" });
      return;
    }
    const previous = { columnId: t.columnId, subState: t.subState, columnName: t.columnName };
    const doneName = boards.find((x) => x.id === t.board.id)?.columns.find((c) => c.id === t.board.doneColumnId)?.name;
    const reopenIds = opts.completeSubtasks ? (t.subtasks ?? []).filter((s) => !s.completed).map((s) => s.id) : [];
    moveTicket(t, t.board.doneColumnId, null, {
      ...(reopenIds.length ? { subtasks: (t.subtasks ?? []).map((s) => ({ ...s, completed: true })) } : {}),
      isDone: true,
      completedAt: new Date().toISOString(),
      columnId: t.board.doneColumnId,
      subState: null,
      ...(doneName ? { columnName: doneName } : {}),
    });
    toast({
      title: "Done",
      description: t.title.slice(0, 80),
      variant: "success",
      actionLabel: "Undo",
      duration: 6000,
      onAction: () => {
        moveTicket(t, previous.columnId, previous.subState, { isDone: false, completedAt: null, ...previous });
        for (const id of reopenIds) sync.enqueue({ kind: "ticket.subtask.patch", ticketId: t.id, id, body: { completed: false } });
      },
    });
  }

  function reschedule(item: TaskItem, day: string | null) {
    if (item.kind === "note") return patchNote(item.id, { scheduledDay: day }, { scheduledDay: day });
    return patchTicket(item.id, { dueDate: dueFromDay(day) }, { dueDate: dueFromDay(day) });
  }

  function setPriority(item: TaskItem, priority: Priority) {
    if (item.kind === "note") return patchNote(item.id, { priority }, { priority });
    return patchTicket(item.id, { priority }, { priority });
  }

  /** Hand a ticket to people (by id), or to nobody with []. Undo restores whoever had it. */
  function assign(item: TaskItem, userIds: string[]) {
    if (item.kind !== "ticket") return;
    const t = item.ticket;
    const board = boards.find((b) => b.id === t.board.id);
    const person = (id: string): TodayAssignee => {
      const u = board?.people?.find((x) => x.id === id);
      return { type: "user", id, name: u?.name ?? (id === meId ? userName ?? "You" : "Someone"), avatarUrl: u?.avatarUrl ?? null, color: u?.avatarColor ?? undefined };
    };
    const before = t.assignees ?? [];
    const next = userIds.map(person);
    patchTicket(t.id, { assigneeType: userIds.length ? "user" : null, assigneeUserIds: userIds }, { assignees: next });
    const who = !userIds.length ? "Unassigned" : userIds[0] === meId ? "It's yours" : `Handed to ${next[0].name.split(/\s+/)[0]}`;
    toast({
      title: who,
      description: t.title.slice(0, 80),
      variant: "success",
      actionLabel: "Undo",
      duration: 6000,
      onAction: () => {
        const agent = before.find((a) => a.type === "agent");
        const body = agent
          ? { assigneeType: "agent", assigneeAgentId: agent.id }
          : { assigneeType: before.length ? "user" : null, assigneeUserIds: before.map((a) => a.id) };
        patchTicket(t.id, body, { assignees: before });
      },
    });
  }

  // Only plain tasks are deleted from a row; a ticket is deleted from inside it.
  function remove(n: TodayNote) {
    sync.enqueue({ kind: "note.delete", id: n.id });
    toast({
      title: "Deleted",
      description: n.body.split("\n")[0].slice(0, 80),
      actionLabel: "Undo",
      onAction: () => sync.enqueue({ kind: "note.restore", note: n }),
    });
  }

  async function moveNoteToBoard(n: TodayNote, board: TodayBoard) {
    const column = board.columns.find((c) => !c.isDone) ?? board.columns[0];
    if (!column) return;
    // Promoting creates a numbered ticket server-side: online only.
    const { status } = sync.getSnapshot();
    if (!status.online || status.pending > 0) {
      toast({ title: "Needs a connection", description: "Moving to a board works once your changes have synced.", variant: "error" });
      return;
    }
    try {
      const { ticket } = await api<{ ticket: SerializedTicket }>(`/api/notes/${n.id}/promote`, {
        body: {
          boardId: board.id,
          columnId: column.id,
          title: n.body.split("\n")[0].slice(0, 200),
          description: n.body.split("\n").slice(1).join("\n").trim() || undefined,
          priority: n.priority !== "none" ? n.priority : undefined,
          dueDate: dueFromDay(n.scheduledDay),
        },
      });
      sync.updateBase((b) => ({
        ...b,
        notes: b.notes.filter((x) => x.id !== n.id),
        tickets: [...b.tickets.filter((x) => x.id !== ticket.id), toTodayTicket(ticket, b.boards)],
      }));
      toast({ title: `Moved to ${board.name}`, description: ticket.title, variant: "success" });
    } catch (e) {
      toast({ title: "Couldn't move to board", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      router.refresh();
    }
  }

  function editNote(n: TodayNote, body: string) {
    const next = body.trim();
    if (!next || next === n.body) return;
    patchNote(n.id, { body: next }, { body: next });
  }

  async function quickAdd(text: string, dayOverride: string | null | undefined) {
    const parsed = parseQuickAdd(text, boards, new Date());
    const day = dayOverride === undefined ? parsed.day ?? todayYmd : dayOverride;
    const priority = parsed.priority ?? undefined;
    const nowIso = new Date().toISOString();
    if (day && day !== todayYmd) setOpen((o) => ({ ...o, [sectionFor(day, todayYmd)]: true }));
    if (parsed.board) {
      const board = boards.find((x) => x.id === parsed.board!.id)!;
      const column = board.columns.find((c) => !c.isDone) ?? board.columns[0];
      if (!column) return;
      const dueDate = dueFromDay(day);
      sync.enqueue({
        kind: "ticket.create",
        body: { boardId: board.id, columnId: column.id, title: parsed.title, priority, dueDate },
        ticket: {
          id: clientId(),
          title: parsed.title,
          number: null,
          priority: priority ?? "medium",
          dueDate,
          columnId: column.id,
          columnName: column.name,
          subState: null,
          completedAt: null,
          isDone: false,
          board: { id: board.id, name: board.name, slug: board.slug, color: board.color, doneColumnId: board.columns.find((c) => c.isDone)?.id ?? null },
          labels: [],
          subtasks: [],
          // A person adding a ticket takes it (the server does the same).
          assignees: meId ? [{ type: "user", id: meId, name: userName ?? "You" }] : [],
          commentCount: 0,
          createdByType: "user",
          createdAt: nowIso,
        },
      });
      return;
    }
    if (day === null) setOpen((o) => ({ ...o, inbox: true }));
    sync.enqueue({
      kind: "note.create",
      body: { body: parsed.title, scheduledDay: day, priority },
      note: { id: clientId(), body: parsed.title, status: "inbox", scheduledDay: day, doneOn: null, priority: priority ?? "none", position: 1e9, createdAt: nowIso, updatedAt: nowIso, ticket: null },
    });
  }

  // Deep link: open whatever holds the row (a closed section, the others
  // shelf), then scroll to it and flash it.
  const linkedHome: SectionKey | "others" | undefined = !focusId
    ? undefined
    : model.others.items.some((it) => it.id === focusId)
      ? "others"
      : model.sections.find((s) => s.items.some((it) => it.id === focusId))?.key;
  const [seenLink, setSeenLink] = React.useState<string | null>(null);
  if (focusId && linkedHome && seenLink !== focusId) {
    setSeenLink(focusId);
    if (linkedHome === "others") setOthersOpen(true);
    else setOpen((o) => ({ ...o, [linkedHome]: true }));
  }
  React.useEffect(() => {
    if (!focusId || seenLink !== focusId) return;
    const el = document.getElementById(`task-${focusId}`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.classList.add("kb-today-flash");
    const t = setTimeout(() => el.classList.remove("kb-today-flash"), 1200);
    return () => clearTimeout(t);
  }, [focusId, seenLink]);

  const visibleSections = model.sections.filter((s) => s.items.length > 0 || s.key === "today");
  const { focus } = useFocus();

  if (focus) {
    return (
      <FocusList
        model={model}
        now={now}
        name={userName}
        renderRow={(it, showDay) => (
          <Row
            item={it}
            todayYmd={todayYmd}
            boards={boards}
            showDay={showDay}
            quiet
            highlight={focusId === it.id}
            onToggleDone={toggleDone}
            onReschedule={reschedule}
            onPriority={setPriority}
            onDelete={remove}
            onMoveToBoard={moveNoteToBoard}
            onEditNote={editNote}
            onSubtask={editSubtasks}
            confirmComplete={guard.confirm}
          />
        )}
        renderDay={(key, renderRow) => {
          const section = model.sections.find((s) => s.key === key)!;
          return (
            <ArrangeList
              items={section.items}
              split={split.isSplit(key)}
              nowPart={key === "today" ? nowPart : null}
              renderRow={(it) => renderRow(it, false)}
              onArrange={(entries) => arrange(section, entries)}
            />
          );
        }}
        splitToggle={(key) => <SplitToggle on={split.isSplit(key)} onClick={() => split.toggle(key)} />}
        composer={(onAdded) => (
          <QuickAdd boards={boards} todayYmd={todayYmd} defaultDay={null} onAdd={quickAdd} onAdded={onAdded} dictationLanguage={dictationLanguage} autoFocus />
        )}
        after={guard.dialog}
      />
    );
  }

  return (
    <div className="min-w-0 space-y-5">
      <QuickAdd boards={boards} todayYmd={todayYmd} onAdd={quickAdd} dictationLanguage={dictationLanguage} autoFocus={!!compose} />

      {visibleSections.map((section) => (
        <Section
          key={section.key}
          section={section}
          open={open[section.key]}
          onToggle={() => setOpen((o) => ({ ...o, [section.key]: !o[section.key] }))}
          todayYmd={todayYmd}
          boards={boards}
          onToggleDone={toggleDone}
          onReschedule={reschedule}
          onPriority={setPriority}
          onDelete={remove}
          onMoveToBoard={moveNoteToBoard}
          onEditNote={editNote}
          onSubtask={editSubtasks}
          onAssign={assign}
          meId={meId}
          confirmComplete={guard.confirm}
          focusId={focusId}
          arrange={
            section.key === "today" || section.key === "tomorrow"
              ? {
                  split: split.isSplit(section.key),
                  onToggleSplit: () => split.toggle(section.key as ArrangeKey),
                  nowPart: section.key === "today" ? nowPart : null,
                  onArrange: (entries) => arrange(section, entries),
                  onPart: (item, part) => setPart(section, item, part),
                }
              : undefined
          }
        />
      ))}
      {model.others.items.length > 0 && (
        <OthersShelf
          groups={model.others.groups}
          count={model.others.items.length}
          open={othersOpen}
          onToggle={() => setOthersOpen((v) => !v)}
          todayYmd={todayYmd}
          boards={boards}
          meId={meId}
          focusId={focusId}
          onToggleDone={toggleDone}
          onReschedule={reschedule}
          onPriority={setPriority}
          onDelete={remove}
          onMoveToBoard={moveNoteToBoard}
          onEditNote={editNote}
          onSubtask={editSubtasks}
          onAssign={assign}
          confirmComplete={guard.confirm}
        />
      )}
      {guard.dialog}
    </div>
  );
}

function sectionFor(day: string, todayYmd: string): SectionKey {
  if (day < todayYmd) return "overdue";
  if (day === todayYmd) return "today";
  if (day === ymd(addDays(parseYmd(todayYmd), 1))) return "tomorrow";
  if (day <= ymd(addDays(parseYmd(todayYmd), 7))) return "week";
  return "later";
}
