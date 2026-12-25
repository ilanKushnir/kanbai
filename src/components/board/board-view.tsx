"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  KeyboardSensor,
  TouchSensor,
  useSensor,
  useSensors,
  pointerWithin,
  rectIntersection,
  closestCenter,
  getFirstCollision,
  MeasuringStrategy,
  type Announcements,
  type CollisionDetection,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { TicketCard } from "./ticket-card";
import { TicketModal } from "./ticket-modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { undoDone } from "@/lib/undo-done";
import { canAssignAgent } from "@/lib/display";
import { type ColumnStage } from "@/lib/column-stage";
import { insertInNewestFirstOrder, moveInNewestFirstOrder } from "@/lib/board-section-visibility";
import type { BoardData } from "@/lib/services/boards";
import { SORT_OPTIONS, columnSort, sortIds } from "@/lib/board-sort";
import type { SerializedTicket } from "@/lib/serialize";
import { useCompleteGuard } from "@/components/today/subtasks";
import {
  type AgentLite,
  type ColumnMeta,
  type Filters,
  type MemberLite,
  type NewAssignee,
  type SectionData,
  buildCols,
  buildContainers,
  buildTicketsById,
  columnFlat,
  columnSectionKeys,
  effectiveSub,
  parseSection,
  sectionKey,
  sectionVisibleLimit,
  visibleSectionIds,
  zoneSection,
  newTempId,
} from "./board-model";
import { useBoardSort } from "./use-board-sort";
import { Toolbar } from "./board-toolbar";
import { AddColumn, Column } from "./board-column";

export function BoardView({
  board,
  agents,
  members = [],
  currentUser,
  initialTicketId,
  switcher,
}: {
  board: BoardData;
  agents: AgentLite[];
  members?: MemberLite[];
  currentUser?: { id: string; name: string } | null;
  initialTicketId?: string;
  /** The kanban ⇄ week view switch, rendered at the start of the toolbar row. */
  switcher?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();

  const [cols, setCols] = React.useState<ColumnMeta[]>(() => buildCols(board));
  const [ticketsById, setTicketsById] = React.useState<Record<string, SerializedTicket>>(() =>
    buildTicketsById(board),
  );
  // containers maps a section key → ordered ticket ids. Empty sections still get a
  // key so they register as drop targets and can receive cards.
  const [containers, setContainers] = React.useState<Record<string, string[]>>(() => buildContainers(board));
  const containersRef = React.useRef(containers);
  const setCont = (next: Record<string, string[]>) => {
    containersRef.current = next;
    setContainers(next);
  };

  // In-flight mutations; while > 0 we don't overwrite local state from props.
  const busyRef = React.useRef(0);
  async function tracked<T>(fn: () => Promise<T>): Promise<T> {
    busyRef.current++;
    try {
      return await fn();
    } finally {
      busyRef.current--;
    }
  }

  const [activeId, setActiveId] = React.useState<string | null>(null);
  // The column whose sub-state drop zones are showing (the column the drag is
  // currently over, when it has sub-states). Null outside a drag.
  const [zoneColId, setZoneColId] = React.useState<string | null>(null);
  // Snapshot of containers at drag start, so a cancel (Escape) or a release onto
  // nothing reverts the optimistic cross-container moves made during onDragOver.
  const dragSnapshot = React.useRef<Record<string, string[]>>({});
  // Into a done column with open subtasks: ask whether they're done too.
  const guard = useCompleteGuard();
  const activeIdRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  // Server truth changed (router.refresh() after an error, focus revalidation,
  // an agent filing tickets) → rebuild local state. Skipped mid-drag/mid-save;
  // the next refresh reconciles then.
  React.useEffect(() => {
    if (activeIdRef.current || busyRef.current > 0) return;
    setCols(buildCols(board));
    setTicketsById(buildTicketsById(board));
    setCont(buildContainers(board));
  }, [board]);

  // Keep an open board fresh: revalidate when the tab regains focus.
  React.useEffect(() => {
    const onFocus = () => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [router]);
  const [selectedId, setSelectedId] = React.useState<string | null>(initialTicketId ?? null);
  // A link to another ticket on the board that's already open.
  const [linkedId, setLinkedId] = React.useState(initialTicketId);
  if (initialTicketId !== linkedId) {
    setLinkedId(initialTicketId);
    if (initialTicketId) setSelectedId(initialTicketId);
  }
  function closeTicket() {
    setSelectedId(null);
    if (initialTicketId) router.replace(pathname, { scroll: false });
  }
  const [celebrateId, setCelebrateId] = React.useState<string | null>(null);
  const [focusedId, setFocusedId] = React.useState<string | null>(null);
  const liveRef = React.useRef<HTMLDivElement>(null);
  const gridRef = React.useRef<{ colId: string; ids: string[] }[]>([]);
  const focusedRef = React.useRef<string | null>(null);

  const [sortPref, saveSortPref] = useBoardSort(board.id);
  // Sorted columns show (and drag from) their sorted order; Manual keeps the stored one.
  const sortContainers = React.useCallback(
    (map: Record<string, string[]>) => {
      const next = { ...map };
      for (const col of cols) {
        const key = columnSort(sortPref, col);
        if (key === "manual") continue;
        // Sections are stored oldest→newest and shown reversed (see visibleSectionIds):
        // sort the shown order, then store it back reversed.
        for (const k of columnSectionKeys(col)) if (next[k]) next[k] = sortIds([...next[k]].reverse(), ticketsById, key).reverse();
      }
      return next;
    },
    [cols, sortPref, ticketsById],
  );
  const sortedContainers = React.useMemo(() => sortContainers(containers), [sortContainers, containers]);
  const sortHinted = React.useRef(false);

  const [filters, setFilters] = React.useState<Filters>({
    q: "",
    priorities: new Set(),
    labelIds: new Set(),
    assignee: "any",
  });
  const activeFilterCount =
    (filters.q ? 1 : 0) + filters.priorities.size + filters.labelIds.size + (filters.assignee !== "any" ? 1 : 0);

  function matches(t: SerializedTicket): boolean {
    if (filters.q) {
      const q = filters.q.toLowerCase();
      if (!t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) return false;
    }
    if (filters.priorities.size && !filters.priorities.has(t.priority)) return false;
    if (filters.labelIds.size && !t.labels.some((l) => filters.labelIds.has(l.id))) return false;
    if (filters.assignee === "agents" && t.assignee?.type !== "agent") return false;
    if (
      filters.assignee === "me" &&
      !(t.assignee?.type === "user" && (t.assignee.id === currentUser?.id || t.assignees?.some((a) => a.id === currentUser?.id)))
    )
      return false;
    if (filters.assignee === "unassigned" && t.assignee) return false;
    return true;
  }

  const sensors = useSensors(
    // Mouse and touch apart: a pointer sensor would take the finger first, and
    // the press-and-hold below would never start.
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    // Space picks a card up and drops it; Enter opens it.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  // Pointer-first collision detection (the canonical dnd-kit multi-container
  // strategy). Whatever is under the cursor wins — so empty columns AND empty
  // sub-state bands are real drop targets — and within a filled container we fall
  // back to the closest card for smooth insertion.
  const collisionDetection = React.useCallback<CollisionDetection>((args) => {
    const pointer = pointerWithin(args);
    // Sub-state zones overlay the hovered column's cards during a drag, so when
    // the pointer sits inside one, the zone IS the target — never the cards or
    // section droppables underneath it.
    const zone = pointer.find((c) => zoneSection(String(c.id)) != null);
    if (zone) return [{ id: zone.id }];
    const intersections = pointer.length ? pointer : rectIntersection(args);
    let overId = getFirstCollision(intersections, "id");
    // Dead space (between columns, below the bands of a sub-stated column): fall
    // back to the nearest droppable so a release never silently lands on nothing.
    if (overId == null) overId = getFirstCollision(closestCenter(args), "id");
    if (overId != null) {
      const cont = containersRef.current;
      const key = String(overId);
      if (key in cont && cont[key].length > 0) {
        const closest = closestCenter({
          ...args,
          droppableContainers: args.droppableContainers.filter(
            (c) => c.id !== overId && cont[key].includes(String(c.id)),
          ),
        });
        const inner = getFirstCollision(closest, "id");
        if (inner != null) overId = inner;
      }
      return [{ id: overId }];
    }
    return [];
  }, []);

  function keyOf(map: Record<string, string[]>, id: string): string | null {
    if (id in map) return id;
    return Object.keys(map).find((k) => map[k].includes(id)) ?? null;
  }

  function onDragStart(e: DragStartEvent) {
    // Drag from what's on screen: sorted columns in their sorted order.
    const shown = sortContainers(containersRef.current);
    setCont(shown);
    dragSnapshot.current = shown;
    const id = String(e.active.id);
    setActiveId(id);
    // Show the origin column's sub-state zones right away.
    const origin = keyOf(containersRef.current, id);
    setZoneColId(origin ? parseSection(origin).colId : null);
  }

  function onDragCancel() {
    setActiveId(null);
    setZoneColId(null);
    setCont(dragSnapshot.current);
  }

  function onDragOver(e: DragOverEvent) {
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    const prev = containersRef.current;
    const zoneKey = zoneSection(overId);
    const activeContainer = keyOf(prev, activeId);
    const overContainer = zoneKey ?? (overId in prev ? overId : keyOf(prev, overId));
    // Keep the hovered column's sub-state zones up while the drag is over it.
    if (overContainer) {
      const colId = parseSection(overContainer).colId;
      setZoneColId((cur) => (cur === colId ? cur : colId));
    }
    if (!activeContainer || !overContainer || activeContainer === overContainer) return;

    const activeItems = prev[activeContainer];
    const overItems = prev[overContainer] ?? [];
    const nextOverItems =
      zoneKey != null || overId in prev
        ? [...overItems.filter((id) => id !== activeId), activeId]
        : insertInNewestFirstOrder(overItems, activeId, overId);
    setCont({
      ...prev,
      [activeContainer]: activeItems.filter((id) => id !== activeId),
      [overContainer]: nextOverItems,
    });
  }

  async function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    setZoneColId(null);
    const { active, over } = e;
    if (!over) {
      // Released onto nothing — undo the optimistic onDragOver reshuffle.
      setCont(dragSnapshot.current);
      return;
    }
    const activeId = String(active.id);
    const overId = String(over.id);
    const prev = containersRef.current;
    const activeContainer = keyOf(prev, activeId);
    if (!activeContainer) return;
    const zoneKey = zoneSection(overId);
    const overContainer = zoneKey ?? (overId in prev ? overId : keyOf(prev, overId));

    let result = prev;
    if (overContainer && activeContainer === overContainer && zoneKey == null) {
      const items = prev[activeContainer];
      const nextItems = overId in prev ? [...items.filter((id) => id !== activeId), activeId] : moveInNewestFirstOrder(items, activeId, overId);
      if (nextItems !== items) {
        result = { ...prev, [activeContainer]: nextItems };
        setCont(result);
      }
    }
    // A release on a zone lands in that band. onDragOver normally moved the card
    // there already; reconcile here in case the final over-change never fired.
    if (zoneKey != null && activeContainer !== zoneKey) {
      result = {
        ...result,
        [activeContainer]: result[activeContainer].filter((id) => id !== activeId),
        [zoneKey]: [...(result[zoneKey] ?? []).filter((id) => id !== activeId), activeId],
      };
      setCont(result);
    }

    const finalContainer = keyOf(result, activeId);
    if (!finalContainer) return;
    const { colId, sub } = parseSection(finalContainer);
    const col = cols.find((c) => c.id === colId);

    // Reordering inside a sorted column: the sort puts it back — say why, once.
    const startKey = keyOf(dragSnapshot.current, activeId);
    if (col && startKey === finalContainer && columnSort(sortPref, col) !== "manual") {
      const before = dragSnapshot.current[finalContainer] ?? [];
      if (before.join() !== (result[finalContainer] ?? []).join() && !sortHinted.current) {
        sortHinted.current = true;
        const label = SORT_OPTIONS.find((o) => o.key === columnSort(sortPref, col))?.label ?? "";
        toast({ title: `“${col.name}” is sorted by ${label.toLowerCase()}`, description: "Pick Manual in the column's sort menu (⇅) to arrange it by hand." });
      }
      setCont(dragSnapshot.current);
      return;
    }
    const position = col ? columnFlat(result, col).indexOf(activeId) : result[finalContainer].indexOf(activeId);

    // Into Done with parts still open: ask first; Cancel puts the card back.
    const moving = ticketsById[activeId];
    const wasDone = cols.find((c) => c.id === moving?.columnId)?.isDone ?? false;
    let completeSubtasks = false;
    if (col?.isDone && !wasDone && moving?.subtasks.some((s) => !s.completed)) {
      const before = dragSnapshot.current;
      const choice = await guard.confirm(moving.title, moving.subtasks);
      if (!choice) {
        setCont(before);
        return;
      }
      completeSubtasks = choice === "all";
    }

    // Drag moves are announced via DndContext's accessibility.announcements.
    if (col?.isDone) {
      setCelebrateId(activeId);
      setTimeout(() => setCelebrateId((id) => (id === activeId ? null : id)), 1100);
    }

    // The destination band already encodes the sub-state — no chooser needed.
    let subState: string | null | undefined;
    if (col?.subStates.length) {
      subState = sub && col.subStates.includes(sub) ? sub : col.subStates[0];
      if ((ticketsById[activeId]?.subState ?? null) !== subState)
        setTicketsById((m) => ({ ...m, [activeId]: { ...m[activeId], subState: subState! } }));
    } else if (ticketsById[activeId]?.subState) {
      subState = null; // moved to a column without sub-states → clear it
      setTicketsById((m) => ({ ...m, [activeId]: { ...m[activeId], subState: null } }));
    }

    void persistMove(activeId, colId, position, subState, completeSubtasks);
  }

  async function persistMove(ticketId: string, columnId: string, position: number, subState?: string | null, completeSubtasks?: boolean) {
    if (ticketId.startsWith("tmp-")) return; // optimistic card not saved yet — nothing to move
    await tracked(async () => {
      try {
        const { ticket } = await api<{ ticket: SerializedTicket }>(`/api/tickets/${ticketId}/move`, {
          body: { columnId, position, ...(subState !== undefined ? { subState } : {}), ...(completeSubtasks ? { completeSubtasks } : {}) },
        });
        setTicketsById((m) => ({ ...m, [ticketId]: ticket }));
      } catch {
        toast({ title: "Couldn't move card", description: "Restoring the board.", variant: "error" });
        router.refresh();
      }
    });
  }

  async function setColumnSubStates(columnId: string, subStates: string[]) {
    const col = cols.find((c) => c.id === columnId);
    // Re-key this column's sections, preserving each card's valid sub-state choice
    // and defaulting the rest to the first band.
    const prev = containersRef.current;
    const oldKeys = col ? columnSectionKeys(col) : [columnId];
    const ids = oldKeys.flatMap((k) => prev[k] ?? []);
    const next = { ...prev };
    oldKeys.forEach((k) => delete next[k]);
    if (subStates.length) {
      subStates.forEach((s) => (next[sectionKey(columnId, s)] = []));
      ids.forEach((id) => next[sectionKey(columnId, effectiveSub(subStates, ticketsById[id]?.subState)!)].push(id));
    } else {
      next[columnId] = ids;
    }
    setCont(next);
    setCols((cs) => cs.map((c) => (c.id === columnId ? { ...c, subStates } : c)));
    // Snap each card's own sub-state onto a valid value too, so the modal and the
    // "Move" menu don't show an orphaned/stale choice (the server does the same).
    setTicketsById((m) => {
      let changed = false;
      const mm = { ...m };
      ids.forEach((id) => {
        if (!mm[id]) return;
        const resolved = subStates.length ? effectiveSub(subStates, mm[id].subState) : null;
        if ((mm[id].subState ?? null) !== (resolved ?? null)) {
          mm[id] = { ...mm[id], subState: resolved };
          changed = true;
        }
      });
      return changed ? mm : m;
    });
    await patchColumn(columnId, { subStates }, "update sub-states");
  }

  /** Move via the "Move to" menu (no drag): mirrors onDragEnd's optimistic update. */
  async function moveTicketTo(ticketId: string, columnId: string, subState?: string) {
    if (ticketId.startsWith("tmp-")) return; // optimistic card not saved yet
    const col = cols.find((c) => c.id === columnId);
    const moving = ticketsById[ticketId];
    let completeSubtasks = false;
    if (col?.isDone && !cols.find((c) => c.id === moving?.columnId)?.isDone) {
      const choice = await guard.confirm(moving?.title ?? "", moving?.subtasks);
      if (!choice) return;
      completeSubtasks = choice === "all";
    }
    const targetSub = effectiveSub(col?.subStates ?? [], subState);
    const targetKey = sectionKey(columnId, targetSub);
    const prev = containersRef.current;
    const from = keyOf(prev, ticketId);
    const sameCol = from ? parseSection(from).colId === columnId : false;
    if (from !== targetKey) {
      const next = { ...prev };
      if (from) next[from] = next[from].filter((x) => x !== ticketId);
      next[targetKey] = [...(next[targetKey] ?? []), ticketId];
      setCont(next);
    }
    if ((ticketsById[ticketId]?.subState ?? null) !== targetSub) {
      setTicketsById((m) => ({ ...m, [ticketId]: { ...m[ticketId], subState: targetSub } }));
    }
    if (col?.isDone && !sameCol) {
      setCelebrateId(ticketId);
      setTimeout(() => setCelebrateId((id) => (id === ticketId ? null : id)), 1100);
    }
    if (liveRef.current)
      liveRef.current.textContent = `Moved ${ticketsById[ticketId]?.title ?? "card"} to ${col?.name ?? ""}${targetSub ? " · " + targetSub : ""}`;
    const flat = col ? columnFlat(containersRef.current, col) : containersRef.current[targetKey] ?? [];
    void persistMove(ticketId, columnId, flat.indexOf(ticketId), targetSub, completeSubtasks);
  }

  async function handleCreate(columnId: string, title: string, assignee?: NewAssignee | null) {
    // Optimistic: show the card instantly (rapid Enter-to-add-another entry),
    // swap in the real ticket when the server answers.
    const col = cols.find((c) => c.id === columnId);
    const sub = col?.subStates.length ? col.subStates[0] : null;
    const key = sectionKey(columnId, sub);
    const tempId = newTempId();
    const now = new Date().toISOString();
    const temp: SerializedTicket = {
      id: tempId,
      number: null,
      boardId: board.id,
      columnId,
      column: col?.name ?? "",
      title,
      description: "",
      position: 0,
      priority: "none",
      subState: sub,
      dueDate: null,
      completedAt: null,
      isDone: col?.isDone ?? false,
      assignee: assignee ? { ...assignee, avatarUrl: null } : null as SerializedTicket["assignee"],
      assignees: assignee ? [{ ...assignee, avatarUrl: null }] : [],
      createdBy: { type: "user", id: currentUser?.id ?? null },
      labels: [],
      subtasks: [],
      commentCount: 0,
      comments: [],
      sourceNoteId: null,
      createdAt: now,
      updatedAt: now,
    };
    setTicketsById((m) => ({ ...m, [tempId]: temp }));
    setCont({ ...containersRef.current, [key]: [...(containersRef.current[key] ?? []), tempId] });

    await tracked(async () => {
      try {
        const { ticket } = await api<{ ticket: SerializedTicket }>("/api/tickets", {
          body: {
            boardId: board.id,
            columnId,
            title,
            ...(assignee
              ? {
                  assigneeType: assignee.type,
                  ...(assignee.type === "user" ? { assigneeUserId: assignee.id } : { assigneeAgentId: assignee.id }),
                }
              : // Explicit "Unassigned": say so, or the server defaults the
                // ticket onto the creator's plate.
                { assigneeType: null }),
          },
        });
        setTicketsById((m) => {
          const mm = { ...m, [ticket.id]: { ...ticket, subState: sub } };
          delete mm[tempId];
          return mm;
        });
        setCont({
          ...containersRef.current,
          [key]: (containersRef.current[key] ?? []).map((id) => (id === tempId ? ticket.id : id)),
        });
      } catch {
        // Roll the temp card back; keep the title in the toast so nothing typed is lost.
        setCont({
          ...containersRef.current,
          [key]: (containersRef.current[key] ?? []).filter((id) => id !== tempId),
        });
        setTicketsById((m) => {
          const mm = { ...m };
          delete mm[tempId];
          return mm;
        });
        toast({ title: "Couldn't add card", description: `“${title}” wasn't saved.`, variant: "error" });
      }
    });
  }

  /** PATCH a column optimistically; on failure toast + restore from the server. */
  async function patchColumn(columnId: string, body: Record<string, unknown>, what: string) {
    await tracked(async () => {
      try {
        await api(`/api/columns/${columnId}`, { method: "PATCH", body });
      } catch {
        toast({ title: `Couldn't ${what}`, description: "Restoring the board.", variant: "error" });
        router.refresh();
      }
    });
  }

  async function renameColumn(columnId: string, name: string) {
    setCols((cs) => cs.map((c) => (c.id === columnId ? { ...c, name } : c)));
    await patchColumn(columnId, { name }, "rename the column");
  }

  async function setWip(columnId: string, wipLimit: number | null) {
    setCols((cs) => cs.map((c) => (c.id === columnId ? { ...c, wipLimit } : c)));
    await patchColumn(columnId, { wipLimit }, "set the WIP limit");
  }

  async function setStage(columnId: string, stage: ColumnStage) {
    // The stage drives isDone server-side (done ⇔ isDone) — mirror that locally.
    setCols((cs) => cs.map((c) => (c.id === columnId ? { ...c, stage, isDone: stage === "done" } : c)));
    await patchColumn(columnId, { stage }, "change the column type");
  }

  async function addColumn(name: string) {
    try {
      const { column } = await api<{ column: ColumnMeta }>("/api/columns", {
        body: { boardId: board.id, name },
      });
      setCols((cs) => [...cs, column]);
      setCont({ ...containersRef.current, [column.id]: [] });
    } catch {
      toast({ title: "Couldn't add column", variant: "error" });
      router.refresh();
    }
  }

  async function moveColumn(columnId: string, dir: "left" | "right") {
    const idx = cols.findIndex((c) => c.id === columnId);
    const swap = dir === "left" ? idx - 1 : idx + 1;
    if (idx < 0 || swap < 0 || swap >= cols.length) return;
    const next = [...cols];
    [next[idx], next[swap]] = [next[swap], next[idx]];
    setCols(next);
    await tracked(async () => {
      try {
        await api("/api/columns/reorder", { body: { boardId: board.id, orderedIds: next.map((c) => c.id) } });
      } catch {
        toast({ title: "Couldn't move the column", description: "Restoring the board.", variant: "error" });
        router.refresh();
      }
    });
  }

  async function deleteColumn(columnId: string) {
    try {
      await api(`/api/columns/${columnId}`, { method: "DELETE" });
      setCols((cs) => cs.filter((c) => c.id !== columnId));
      const next = { ...containersRef.current };
      Object.keys(next).forEach((k) => {
        if (parseSection(k).colId === columnId) delete next[k];
      });
      setCont(next);
      toast({ title: "Column deleted", variant: "default" });
    } catch (e) {
      toast({ title: "Couldn't delete column", description: e instanceof Error ? e.message : undefined, variant: "error" });
    }
  }

  function handleTicketUpdated(t: SerializedTicket) {
    setTicketsById((m) => ({ ...m, [t.id]: t }));
    const col = cols.find((c) => c.id === t.columnId);
    const targetKey = sectionKey(t.columnId, effectiveSub(col?.subStates ?? [], t.subState));
    const cur = keyOf(containersRef.current, t.id);
    if (cur !== targetKey) {
      const next = { ...containersRef.current };
      if (cur) next[cur] = next[cur].filter((id) => id !== t.id);
      next[targetKey] = [...(next[targetKey] ?? []), t.id];
      setCont(next);
    }
  }

  function handleTicketDeleted(id: string) {
    const cur = keyOf(containersRef.current, id);
    if (cur) setCont({ ...containersRef.current, [cur]: containersRef.current[cur].filter((x) => x !== id) });
    closeTicket();
  }

  const hasDoneColumn = cols.some((c) => c.isDone);
  const finishing = React.useRef(new Set<string>());
  async function quickDone(ticketId: string) {
    const before = ticketsById[ticketId];
    if (!before || ticketId.startsWith("tmp-") || finishing.current.has(ticketId)) return;
    finishing.current.add(ticketId);
    try {
      const choice = await guard.confirm(before.title, before.subtasks);
      if (!choice) return;
      await tracked(() => moveTicketToDone(ticketId, { completeSubtasks: choice === "all" }));
      offerUndo(before);
    } catch (e) {
      toast({ title: "Couldn't mark done", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      finishing.current.delete(ticketId);
    }
  }

  function offerUndo(before: SerializedTicket) {
    toast({
      title: "Done",
      description: before.title,
      variant: "success",
      actionLabel: "Undo",
      duration: 7000,
      onAction: () =>
        void tracked(() => undoDone(before)).then(handleTicketUpdated, () => {
          toast({ title: "Couldn't undo", variant: "error" });
          router.refresh();
        }),
    });
  }

  async function moveTicketToDone(ticketId: string, opts: { completeSubtasks?: boolean } = {}): Promise<SerializedTicket> {
    const doneColumn = cols.find((c) => c.isDone);
    if (!doneColumn) throw new Error("No done column is configured for this board.");
    const sub = doneColumn.subStates.length ? doneColumn.subStates[0] : null;
    const targetKey = sectionKey(doneColumn.id, sub);
    const prev = containersRef.current;
    const from = keyOf(prev, ticketId);
    const sameCol = from ? parseSection(from).colId === doneColumn.id : false;
    const flat = columnFlat(prev, doneColumn);
    const position = sameCol ? Math.max(0, flat.indexOf(ticketId)) : flat.length;
    const { ticket } = await api<{ ticket: SerializedTicket }>(`/api/tickets/${ticketId}/move`, {
      body: { columnId: doneColumn.id, position, subState: sub, completeSubtasks: opts.completeSubtasks },
    });

    setTicketsById((m) => ({ ...m, [ticketId]: ticket }));
    if (!sameCol) {
      const next = { ...containersRef.current };
      if (from) next[from] = next[from].filter((id) => id !== ticketId);
      next[targetKey] = [...(next[targetKey] ?? []), ticketId];
      setCont(next);
      setCelebrateId(ticketId);
      setTimeout(() => setCelebrateId((id) => (id === ticketId ? null : id)), 1100);
    }
    if (liveRef.current) liveRef.current.textContent = `Marked ${ticketsById[ticketId]?.title ?? "card"} done`;
    return ticket;
  }

  // Keyboard navigation across cards (arrows move, Enter opens). Only from the
  // page itself or a card: any other focused control keeps its own keys, and so
  // does a card being dragged with the keyboard.
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (selectedId || activeIdRef.current || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const ae = document.activeElement;
      if (ae && ae !== document.body && !ae.id.startsWith("tk-") && ae.tagName !== "MAIN") return;
      if (document.querySelector("[role=dialog], [role=menu]")) return;
      if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Enter"].includes(e.key)) return;
      const all = gridRef.current;
      if (!all.some((c) => c.ids.length)) return;
      e.preventDefault();
      const cur = ae?.id.startsWith("tk-") ? ae.id.slice(3) : focusedRef.current;
      let ci = all.findIndex((c) => c.ids.includes(cur ?? ""));
      if (ci < 0) {
        setFocusedId(all.find((c) => c.ids.length)!.ids[0]);
        return;
      }
      if (e.key === "Enter") {
        if (cur) setSelectedId(cur);
        return;
      }
      let ri = all[ci].ids.indexOf(cur!);
      if (e.key === "ArrowDown") ri = Math.min(ri + 1, all[ci].ids.length - 1);
      else if (e.key === "ArrowUp") ri = Math.max(ri - 1, 0);
      else {
        const dir = e.key === "ArrowRight" ? 1 : -1;
        let nc = ci + dir;
        while (nc >= 0 && nc < all.length && all[nc].ids.length === 0) nc += dir;
        if (nc >= 0 && nc < all.length) {
          ci = nc;
          ri = Math.min(ri, all[ci].ids.length - 1);
        }
      }
      setFocusedId(all[ci].ids[ri]);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedId]);

  React.useEffect(() => {
    if (!focusedId) return;
    const el = document.getElementById(`tk-${focusedId}`);
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
    el?.focus({ preventScroll: true }); // a screen reader follows along
  }, [focusedId]);

  const view = activeId ? containers : sortedContainers;
  const grid = cols.map((col) => {
    const sections: SectionData[] = columnSectionKeys(col).map((key, i) => {
      const ids = view[key] ?? [];
      const visibleIds = activeFilterCount ? ids.filter((id) => ticketsById[id] && matches(ticketsById[id])) : ids;
      return { key, sub: col.subStates.length ? col.subStates[i] : null, allIds: ids, visibleIds };
    });
    return {
      col,
      sections,
      allIds: sections.flatMap((s) => s.allIds),
      visibleIds: sections.flatMap((s) => s.visibleIds),
    };
  });
  // Keyboard-nav walks only cards that are actually rendered (each section
  // collapses its oldest cards past the visible limit).
  React.useEffect(() => {
    focusedRef.current = focusedId;
    gridRef.current = grid.map((g) => ({
      colId: g.col.id,
      ids: g.sections.flatMap((s) => visibleSectionIds(s.visibleIds, sectionVisibleLimit(g.col.subStates.length > 0))),
    }));
  });

  const activeTicket = activeId ? ticketsById[activeId] : null;
  const selectedTicket = selectedId ? ticketsById[selectedId] : null;

  // Pickers only offer agents the current user may assign (own + workspace
  // agents) — other users' agents stay visible on cards, just not assignable.
  // The server enforces the same rule.
  const assignableAgents = agents.filter((a) => canAssignAgent(a, currentUser?.id));

  // Human-readable screen-reader announcements (the droppable ids embed a NUL
  // separator + sub-state, which would otherwise be read verbatim).
  const describeOver = (id: string) => {
    const key = zoneSection(id) ?? keyOf(containersRef.current, id) ?? id;
    const { colId, sub } = parseSection(key);
    const col = cols.find((c) => c.id === colId);
    return `${col?.name ?? "column"}${sub ? " · " + sub : ""}`;
  };
  const cardTitle = (id: string) => ticketsById[id]?.title ?? "card";
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${cardTitle(String(active.id))}.`,
    onDragOver: ({ active, over }) =>
      over ? `${cardTitle(String(active.id))} over ${describeOver(String(over.id))}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `Dropped ${cardTitle(String(active.id))} in ${describeOver(String(over.id))}.`
        : `Dropped ${cardTitle(String(active.id))}.`,
    onDragCancel: ({ active }) => `Cancelled moving ${cardTitle(String(active.id))}.`,
  };

  return (
    <div className="flex h-full flex-col">
      <Toolbar
        filters={filters}
        setFilters={setFilters}
        activeFilterCount={activeFilterCount}
        labels={board.labels}
        switcher={switcher}
        sortPref={sortPref}
        onSortAll={(key) => saveSortPref({ all: key, cols: {} })}
      />

      <DndContext
        id="kanbai-board"
        sensors={sensors}
        collisionDetection={collisionDetection}
        // Sub-state zones mount mid-drag (when the drag first hovers a column),
        // so droppable rects must be re-measured continuously, not just at start.
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        accessibility={{ announcements }}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto overflow-y-hidden px-4 pb-4 md:px-6 lg:px-8">
          {grid.map(({ col, sections, allIds }, i) => (
            <Column
              key={col.id}
              col={col}
              index={i}
              total={cols.length}
              totalCount={allIds.length}
              sections={sections}
              ticketsById={ticketsById}
              celebrateId={celebrateId}
              focusedId={focusedId}
              dragging={activeId != null}
              zonesActive={activeId != null && zoneColId === col.id}
              allColumns={cols}
              members={members}
              agents={assignableAgents}
              currentUser={currentUser}
              onMoveTo={moveTicketTo}
              onCardClick={(id) => !id.startsWith("tmp-") && setSelectedId(id)}
              onDone={hasDoneColumn ? (id) => void quickDone(id) : undefined}
              onCreate={(title, assignee) => handleCreate(col.id, title, assignee)}
              onRename={(name) => renameColumn(col.id, name)}
              onSetWip={(n) => setWip(col.id, n)}
              onSetStage={(s) => setStage(col.id, s)}
              onSetSubStates={(s) => setColumnSubStates(col.id, s)}
              onMove={(dir) => moveColumn(col.id, dir)}
              onDelete={() => deleteColumn(col.id)}
              sort={columnSort(sortPref, col)}
              sortOverridden={sortPref.cols[col.id] != null}
              onSort={(key) => {
                const cols = { ...sortPref.cols };
                if (key) cols[col.id] = key;
                else delete cols[col.id];
                saveSortPref({ ...sortPref, cols });
              }}
              onSortAll={(key) => saveSortPref({ all: key, cols: {} })}
            />
          ))}

          <AddColumn onCreate={addColumn} />
        </div>

        <DragOverlay dropAnimation={null}>
          {activeTicket ? (
            <div className="w-72 rotate-2">
              <TicketCard ticket={activeTicket} className="kb-dragging" />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <div ref={liveRef} aria-live="polite" className="sr-only" />

      {selectedTicket && (
        <TicketModal
          ticket={selectedTicket}
          columns={cols}
          labels={board.labels}
          agents={assignableAgents}
          members={members}
          currentUser={currentUser}
          onClose={closeTicket}
          onUpdated={handleTicketUpdated}
          onDeleted={handleTicketDeleted}
          onMoveToDone={(opts) => moveTicketToDone(selectedTicket.id, opts)}
          onDoneComplete={offerUndo}
        />
      )}
      {guard.dialog}
    </div>
  );
}
