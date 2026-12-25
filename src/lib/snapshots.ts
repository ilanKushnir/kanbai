import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { shortId } from "@/lib/password";
import type { Prisma } from "@/generated/prisma";
import type { Actor } from "@/lib/services/tickets";

/**
 * Board-state snapshots — a lightweight "undo" for agentic changes.
 *
 * Model: a snapshot is taken lazily, ONCE, before the first action of an agent
 * run (a "session"). It is NOT taken again until the next manual user action
 * resets the session. So a whole batch of agent edits is covered by a single
 * pre-session snapshot you can restore to.
 *
 *   user action            → session closed  (next agent action snapshots)
 *   agent action (1st)     → SNAPSHOT, session open
 *   agent action (2..n)    → no snapshot (session already open)
 *   user action            → session closed
 *   agent action           → SNAPSHOT again
 */

const DEFAULT_LIMIT = 20;

// ── capture ──────────────────────────────────────────────────────────────────

type SnapTicket = {
  id: string;
  columnId: string;
  number: number | null;
  title: string;
  description: string;
  position: number;
  priority: string;
  subState?: string | null;
  dueDate: string | null;
  // Optional: snapshots taken before completedAt/multi-assign existed won't carry these.
  completedAt?: string | null;
  assigneeType: string | null;
  assigneeUserId: string | null;
  /** All human assignees in display order (first = primary). */
  assigneeUserIds?: string[];
  assigneeAgentId: string | null;
  createdByType: string;
  createdById: string | null;
  sourceNoteId: string | null;
  createdAt: string;
  labelIds: string[];
  comments: { id: string; authorType: string; authorId: string | null; authorName: string; body: string; createdAt: string }[];
  // Optional: snapshots taken before subtasks existed won't carry this key.
  subtasks?: { id: string; title: string; completed: boolean; position: number; createdByType: string; createdById: string | null; createdAt: string }[];
};
type SnapBoard = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string;
  icon: string;
  position: number;
  archived: boolean;
  createdAt: string;
  labels: { id: string; name: string; color: string }[];
  columns: {
    id: string;
    name: string;
    position: number;
    wipLimit: number | null;
    isDone: boolean;
    stage?: string | null;
    subStates?: string | null;
  }[];
  tickets: SnapTicket[];
};

/** Serialize every board (with columns, tickets, labels, comments) in a workspace. */
export async function captureWorkspaceBoards(workspaceId: string): Promise<{ boards: SnapBoard[]; boardCount: number; ticketCount: number }> {
  const boards = await db.board.findMany({
    where: { workspaceId },
    orderBy: { position: "asc" },
    include: {
      labels: true,
      columns: { orderBy: { position: "asc" } },
      tickets: {
        where: { deletedAt: null },
        orderBy: { position: "asc" },
        include: {
          labels: { select: { labelId: true } },
          assignees: { orderBy: { position: "asc" }, select: { userId: true } },
          comments: { orderBy: { createdAt: "asc" } },
          subtasks: { orderBy: { position: "asc" } },
        },
      },
    },
  });
  let ticketCount = 0;
  const payload: SnapBoard[] = boards.map((b) => {
    ticketCount += b.tickets.length;
    return {
      id: b.id,
      name: b.name,
      slug: b.slug,
      description: b.description,
      color: b.color,
      icon: b.icon,
      position: b.position,
      archived: b.archived,
      createdAt: b.createdAt.toISOString(),
      labels: b.labels.map((l) => ({ id: l.id, name: l.name, color: l.color })),
      columns: b.columns.map((c) => ({
        id: c.id,
        name: c.name,
        position: c.position,
        wipLimit: c.wipLimit,
        isDone: c.isDone,
        stage: c.stage,
        subStates: c.subStates,
      })),
      tickets: b.tickets.map((t) => ({
        id: t.id,
        columnId: t.columnId,
        number: t.number,
        title: t.title,
        description: t.description,
        position: t.position,
        priority: t.priority,
        subState: t.subState,
        dueDate: t.dueDate ? t.dueDate.toISOString() : null,
        completedAt: t.completedAt ? t.completedAt.toISOString() : null,
        assigneeType: t.assigneeType,
        assigneeUserId: t.assigneeUserId,
        assigneeUserIds: t.assignees.map((a) => a.userId),
        assigneeAgentId: t.assigneeAgentId,
        createdByType: t.createdByType,
        createdById: t.createdById,
        sourceNoteId: t.sourceNoteId,
        createdAt: t.createdAt.toISOString(),
        labelIds: t.labels.map((tl) => tl.labelId),
        comments: t.comments.map((c) => ({
          id: c.id,
          authorType: c.authorType,
          authorId: c.authorId,
          authorName: c.authorName,
          body: c.body,
          createdAt: c.createdAt.toISOString(),
        })),
        subtasks: t.subtasks.map((s) => ({
          id: s.id,
          title: s.title,
          completed: s.completed,
          position: s.position,
          createdByType: s.createdByType,
          createdById: s.createdById,
          createdAt: s.createdAt.toISOString(),
        })),
      })),
    };
  });
  return { boards: payload, boardCount: boards.length, ticketCount };
}

// ── create + prune ───────────────────────────────────────────────────────────

export async function createSnapshot(
  workspaceId: string,
  opts: { kind?: string; reason?: string; agentId?: string | null; agentName?: string | null },
) {
  const cap = await captureWorkspaceBoards(workspaceId);
  const snap = await db.snapshot.create({
    data: {
      workspaceId,
      kind: opts.kind ?? "manual",
      reason: opts.reason ?? "",
      agentId: opts.agentId ?? null,
      agentName: opts.agentName ?? null,
      payload: JSON.stringify({ boards: cap.boards }),
      boardCount: cap.boardCount,
      ticketCount: cap.ticketCount,
    },
  });
  await pruneSnapshots(workspaceId);
  return snap;
}

/** Keep only the newest `snapshotLimit` snapshots per workspace. */
async function pruneSnapshots(workspaceId: string) {
  const ws = await db.workspace.findUnique({ where: { id: workspaceId }, select: { snapshotLimit: true } });
  const limit = Math.min(200, Math.max(1, ws?.snapshotLimit ?? DEFAULT_LIMIT));
  const stale = await db.snapshot.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "desc" },
    skip: limit,
    select: { id: true },
  });
  if (stale.length) await db.snapshot.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
}

// ── session hooks ─────────────────────────────────────────────────────────────

/**
 * Called at the start of an AGENT board mutation. Atomically claims the session
 * (only the first concurrent caller flips false→true) and snapshots once.
 */
export async function guardAgentSnapshot(workspaceId: string, agent: { id?: string | null; name: string }) {
  const claimed = await db.workspace.updateMany({
    where: { id: workspaceId, agentSessionActive: false },
    data: { agentSessionActive: true },
  });
  if (claimed.count !== 1) return; // another action already opened this session
  try {
    await createSnapshot(workspaceId, {
      kind: "auto",
      reason: `Before ${agent.name} session`,
      agentId: agent.id ?? null,
      agentName: agent.name,
    });
  } catch (e) {
    // If capture failed, release the claim so the next agent action retries —
    // never strand a session "open" with no snapshot to restore to.
    await db.workspace
      .updateMany({ where: { id: workspaceId, agentSessionActive: true }, data: { agentSessionActive: false } })
      .catch(() => {});
    throw e;
  }
}

/** Called on a manual (user) board mutation — closes the agent session so the next agent action snapshots again. */
export async function markManualAction(workspaceId: string) {
  await db.workspace.updateMany({
    where: { id: workspaceId, agentSessionActive: true },
    data: { agentSessionActive: false },
  });
}

/** Single entry point for the service layer: branch on actor type. */
export async function onMutation(actor: Actor, workspaceId: string) {
  if (actor.type === "agent") {
    await guardAgentSnapshot(workspaceId, { id: actor.id, name: actor.name });
  } else if (actor.type === "user") {
    await markManualAction(workspaceId);
  }
}

// ── list / restore ─────────────────────────────────────────────────────────────

export type SnapshotMeta = {
  id: string;
  kind: string;
  reason: string;
  agentName: string | null;
  boardCount: number;
  ticketCount: number;
  createdAt: string;
};

export async function listSnapshots(workspaceId: string): Promise<SnapshotMeta[]> {
  const rows = await db.snapshot.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "desc" },
    select: { id: true, kind: true, reason: true, agentName: true, boardCount: true, ticketCount: true, createdAt: true },
  });
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

export async function deleteSnapshot(snapshotId: string, workspaceId: string) {
  const snap = await db.snapshot.findUnique({ where: { id: snapshotId }, select: { workspaceId: true } });
  if (!snap || snap.workspaceId !== workspaceId) throw new HttpError(404, "Snapshot not found");
  await db.snapshot.delete({ where: { id: snapshotId } });
}

/**
 * Restore a workspace's boards to a snapshot. Boards in the snapshot are put
 * back as they were (same ids, so note→ticket links survive); boards created
 * since are left alone, and so is the trash. A pre-restore snapshot comes
 * first, so the restore itself can be undone.
 */
export async function restoreSnapshot(snapshotId: string, workspaceId: string) {
  const snap = await db.snapshot.findUnique({ where: { id: snapshotId } });
  if (!snap || snap.workspaceId !== workspaceId) throw new HttpError(404, "Snapshot not found");

  let boards: SnapBoard[];
  try {
    boards = JSON.parse(snap.payload).boards;
  } catch {
    throw new HttpError(422, "Snapshot payload is corrupt");
  }

  // Safety net: capture current state before we overwrite it, and close any agent session.
  await createSnapshot(workspaceId, { kind: "pre_restore", reason: "Before restoring a snapshot" });
  await markManualAction(workspaceId);

  // One transaction for every board: a failure anywhere leaves everything as it was.
  await db.$transaction(await buildRestoreOps(workspaceId, boards));
  return snap;
}

async function buildRestoreOps(workspaceId: string, boards: SnapBoard[]): Promise<Prisma.PrismaPromise<unknown>[]> {
  const tickets = boards.flatMap((b) => b.tickets);
  const boardIds = boards.map((b) => b.id);
  const snapTicketIds = new Set(tickets.map((t) => t.id));

  // Everything the snapshot may point at that could be gone by now, plus who
  // holds each source note (sourceNoteId is unique across all boards).
  const [users, agents, notes, current, otherBoards] = await Promise.all([
    db.user.findMany({ select: { id: true } }),
    db.agent.findMany({ where: { workspaceId }, select: { id: true } }),
    db.note.findMany({ where: { id: { in: tickets.flatMap((t) => t.sourceNoteId ?? []) } }, select: { id: true } }),
    db.ticket.findMany({ where: { board: { workspaceId } }, select: { id: true, boardId: true, deletedAt: true, sourceNoteId: true } }),
    db.board.findMany({ where: { workspaceId, id: { notIn: boardIds } }, select: { slug: true } }),
  ]);
  const userIds = new Set(users.map((u) => u.id));
  const agentIds = new Set(agents.map((a) => a.id));
  const noteIds = new Set(notes.map((n) => n.id));
  const takenSlugs = new Set(otherBoards.map((b) => b.slug));

  // Replaced: whatever the snapshot recreates, wherever it sits now (moved to
  // another board, or in the trash), and tickets added to its boards since.
  // Other trashed tickets stay in the trash.
  const replaced = current.filter((t) => snapTicketIds.has(t.id) || (boardIds.includes(t.boardId) && !t.deletedAt));
  const replacedIds = new Set(replaced.map((t) => t.id));
  const heldNotes = new Set(current.filter((t) => !replacedIds.has(t.id)).map((t) => t.sourceNoteId));
  const sourceNote = (t: SnapTicket) =>
    t.sourceNoteId && noteIds.has(t.sourceNoteId) && !heldNotes.has(t.sourceNoteId) ? t.sourceNoteId : null;
  const linkedNotes = tickets.flatMap((t) => sourceNote(t) ?? []);
  const freedNotes = replaced.flatMap((t) => t.sourceNoteId ?? []).filter((id) => !linkedNotes.includes(id));

  return [
    // Cascades to labels, assignees, subtasks and comments; all are recreated below.
    ...replaced.map((t) => db.ticket.delete({ where: { id: t.id } })),
    // A task filed as a ticket is a task again once that ticket is gone, and the other way round.
    db.note.updateMany({ where: { id: { in: freedNotes }, status: "sorted" }, data: { status: "inbox" } }),
    db.note.updateMany({ where: { id: { in: linkedNotes }, status: "inbox" }, data: { status: "sorted" } }),
    ...boards.flatMap((b) => {
      const meta = { name: b.name, description: b.description, color: b.color, icon: b.icon, position: b.position, archived: b.archived };
      const slug = takenSlugs.has(b.slug) ? `${b.slug}-r${shortId(4)}` : b.slug;
      const columnIds = b.columns.map((c) => c.id);
      const labelIds = b.labels.map((l) => l.id);
      return [
        // The public link is left as it is: a restore must never re-publish a board.
        db.board.upsert({
          where: { id: b.id },
          update: meta,
          create: { id: b.id, workspaceId, slug, createdAt: new Date(b.createdAt), ...meta },
        }),
        ...b.labels.map((l) =>
          db.label.upsert({
            where: { id: l.id },
            update: { name: l.name, color: l.color },
            create: { id: l.id, boardId: b.id, name: l.name, color: l.color },
          }),
        ),
        ...b.columns.map(({ id, ...rest }) => {
          // Older snapshots have neither; left out, the column would keep today's.
          const c = { ...rest, stage: rest.stage ?? null, subStates: rest.subStates ?? null };
          return db.column.upsert({ where: { id }, update: c, create: { id, boardId: b.id, ...c } });
        }),
        // Trashed tickets are all that is left here. They keep a column to come
        // back to, and give up a number the snapshot needs.
        ...(columnIds.length
          ? [db.ticket.updateMany({ where: { boardId: b.id, columnId: { notIn: columnIds } }, data: { columnId: columnIds[0] } })]
          : []),
        db.ticket.updateMany({
          where: { boardId: b.id, number: { in: b.tickets.flatMap((t) => t.number ?? []) } },
          data: { number: null },
        }),
        db.column.deleteMany({ where: { boardId: b.id, id: { notIn: columnIds } } }),
        db.label.deleteMany({ where: { boardId: b.id, id: { notIn: labelIds } } }),
        ...b.tickets.map((t) => {
          // Snapshots from before multi-assign carry only the single person.
          const people = (t.assigneeUserIds ?? (t.assigneeUserId ? [t.assigneeUserId] : [])).filter((id) => userIds.has(id));
          const toAgent = t.assigneeType === "agent" && t.assigneeAgentId && agentIds.has(t.assigneeAgentId);
          return db.ticket.create({
            data: {
              id: t.id,
              boardId: b.id,
              columnId: t.columnId,
              number: t.number,
              title: t.title,
              description: t.description,
              position: t.position,
              priority: t.priority,
              subState: t.subState ?? null,
              dueDate: t.dueDate ? new Date(t.dueDate) : null,
              completedAt: t.completedAt ? new Date(t.completedAt) : null,
              assigneeType: toAgent ? "agent" : people.length ? "user" : null,
              assigneeUserId: toAgent ? null : people[0] ?? null,
              assigneeAgentId: toAgent ? t.assigneeAgentId : null,
              assignees: { create: (toAgent ? [] : people).map((userId, position) => ({ userId, position })) },
              createdByType: t.createdByType,
              createdById: t.createdById && userIds.has(t.createdById) ? t.createdById : null,
              sourceNoteId: sourceNote(t),
              createdAt: new Date(t.createdAt),
              labels: { create: t.labelIds.filter((id) => labelIds.includes(id)).map((labelId) => ({ labelId })) },
              subtasks: { create: (t.subtasks ?? []).map((s) => ({ ...s, createdAt: new Date(s.createdAt) })) },
              comments: { create: t.comments.map((c) => ({ ...c, createdAt: new Date(c.createdAt) })) },
            },
          });
        }),
      ];
    }),
  ];
}
