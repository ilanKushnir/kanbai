import { db } from "@/lib/db";
import type { Column } from "@/generated/prisma";
import { HttpError } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { shortToken } from "@/lib/password";
import { ticketInclude, serializeTicket, serializePublicTicket, type UserLite } from "@/lib/serialize";
import { parseSubStates, stringifySubStates } from "@/lib/substates";
import { resolveColumnStage, type ColumnStage } from "@/lib/column-stage";
import { onMutation } from "@/lib/snapshots";
import { reconcileColumnSubStates, type Actor } from "./tickets";

async function uniqueBoardSlug(workspaceId: string, name: string) {
  const base = slugify(name);
  const boards = await db.board.findMany({ where: { workspaceId, slug: { startsWith: base } }, select: { slug: true } });
  const taken = new Set(boards.map((b) => b.slug));
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

/** After the last one: a count would collide once something in the middle was deleted. */
async function nextBoardPosition(workspaceId: string) {
  const { _max } = await db.board.aggregate({ where: { workspaceId }, _max: { position: true } });
  return (_max.position ?? -1) + 1;
}

/**
 * Order a done column's tickets by completion time. Everywhere else keeps the
 * manual `position` order the query already returned. `newestFirst` picks the
 * final display direction: the authenticated board stores oldest→newest and
 * reverses for display, so it wants ascending; the public page renders as-is,
 * so it wants descending. A missing completedAt (legacy rows) falls back to
 * createdAt so nothing sorts to a random spot.
 */
export function orderColumnTickets<T extends { completedAt: Date | null; createdAt: Date }>(
  tickets: T[],
  isDone: boolean,
  newestFirst: boolean,
): T[] {
  if (!isDone) return tickets;
  const key = (t: T) => (t.completedAt ?? t.createdAt).getTime();
  const asc = [...tickets].sort((a, b) => key(a) - key(b));
  return newestFirst ? asc.reverse() : asc;
}

export function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "board"
  );
}

const DEFAULT_COLUMNS = [
  { name: "Ideas", isDone: false, stage: "intake" },
  { name: "Backlog", isDone: false, stage: "backlog" },
  { name: "In Work", isDone: false, stage: "active" },
  { name: "Done", isDone: true, stage: "done" },
];

export async function createBoard(
  workspaceId: string,
  input: { name: string; description?: string; color?: string },
  actor: Actor,
) {
  return createBoardWithStructure(workspaceId, input, actor);
}

/**
 * Update board metadata and/or archive state. Archiving is the reversible
 * "delete": the board (and every ticket) stays intact and `archived: false`
 * brings it back. Logs board.updated / board.archived / board.unarchived.
 */
export async function updateBoard(
  boardId: string,
  input: { name?: string; description?: string | null; color?: string; archived?: boolean },
  actor: Actor,
) {
  const board = await db.board.update({
    where: { id: boardId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.archived !== undefined ? { archived: input.archived } : {}),
    },
    select: { id: true, name: true, slug: true, description: true, color: true, archived: true },
  });
  const fields = Object.keys(input).filter((k) => (input as Record<string, unknown>)[k] !== undefined);
  await logActivity({
    actor,
    action: input.archived === true ? "board.archived" : input.archived === false ? "board.unarchived" : "board.updated",
    boardId,
    meta: { name: board.name, fields },
  });
  return board;
}

/** Full board payload for the Kanban page or agent API. */
export async function getBoardWithData(
  workspaceId: string,
  ident: { slug?: string; id?: string },
) {
  const board = await db.board.findFirst({
    where: { workspaceId, ...(ident.id ? { id: ident.id } : { slug: ident.slug }) },
    include: {
      labels: true,
      columns: {
        orderBy: { position: "asc" },
        include: {
          tickets: { where: { deletedAt: null }, orderBy: { position: "asc" }, include: ticketInclude },
        },
      },
    },
  });
  if (!board) throw new HttpError(404, "Board not found");

  const members = await db.workspaceMember.findMany({
    where: { workspaceId },
    include: { user: true },
  });
  const usersById = new Map<string, UserLite>(
    members.map((m) => [m.user.id, { id: m.user.id, name: m.user.name, avatarUrl: m.user.avatarUrl, avatarColor: m.user.avatarColor }]),
  );

  return {
    id: board.id,
    name: board.name,
    slug: board.slug,
    description: board.description,
    color: board.color,
    icon: board.icon,
    archived: board.archived,
    isPublic: board.isPublic,
    publicId: board.publicId,
    labels: board.labels.map((l) => ({ id: l.id, name: l.name, color: l.color })),
    columns: board.columns.map((c) => ({
      id: c.id,
      name: c.name,
      isDone: c.isDone,
      stage: resolveColumnStage(c.stage, c.name, c.isDone),
      wipLimit: c.wipLimit,
      subStates: parseSubStates(c.subStates),
      // Done columns are ordered by completion time (newest lands on top after the
      // board's newest-first reversal); other columns keep their manual order.
      tickets: orderColumnTickets(c.tickets, c.isDone, false).map((t) => serializeTicket(t, usersById)),
    })),
  };
}

export type BoardData = Awaited<ReturnType<typeof getBoardWithData>>;

/** Create a board with custom columns + labels (used by the migration agent API). */
export async function createBoardWithStructure(
  workspaceId: string,
  input: {
    name: string;
    description?: string;
    color?: string;
    columns?: { name: string; isDone?: boolean; stage?: ColumnStage }[];
    labels?: { name: string; color?: string }[];
    createdAt?: string | null;
  },
  actor: Actor,
) {
  await onMutation(actor, workspaceId);
  const slug = await uniqueBoardSlug(workspaceId, input.name);
  const cols = input.columns?.length ? input.columns : DEFAULT_COLUMNS;
  const board = await db.board.create({
    data: {
      workspaceId,
      name: input.name,
      slug,
      description: input.description,
      color: input.color ?? "iris",
      position: await nextBoardPosition(workspaceId),
      ...(input.createdAt ? { createdAt: new Date(input.createdAt) } : {}),
      // stage "done" and the isDone flag imply each other — keep them in lockstep.
      columns: {
        create: cols.map((c, i) => ({
          name: c.name,
          isDone: c.stage ? c.stage === "done" : c.isDone ?? false,
          stage: c.stage ?? (c.isDone ? "done" : null),
          position: i,
        })),
      },
      labels: input.labels?.length
        ? { create: input.labels.map((l) => ({ name: l.name, color: l.color ?? "slate" })) }
        : undefined,
    },
    include: {
      columns: { orderBy: { position: "asc" }, select: { id: true, name: true, isDone: true, stage: true } },
      labels: { select: { id: true, name: true, color: true } },
    },
  });
  await logActivity({ actor, action: "board.created", boardId: board.id, meta: { name: board.name } });
  return board;
}

export function serializeColumn(c: Column) {
  return {
    id: c.id,
    name: c.name,
    isDone: c.isDone,
    stage: resolveColumnStage(c.stage, c.name, c.isDone),
    wipLimit: c.wipLimit,
    position: c.position,
    subStates: parseSubStates(c.subStates),
  };
}

// Columns: one implementation for the app and the agent API. Callers have
// already checked access to the board (and that the column is on it).

/** Add a column at the end of the board. */
export async function createBoardColumn(
  workspaceId: string,
  boardId: string,
  input: { name: string; isDone?: boolean; stage?: ColumnStage },
  actor: Actor,
) {
  await onMutation(actor, workspaceId);
  const { _max } = await db.column.aggregate({ where: { boardId }, _max: { position: true } });
  const column = await db.column.create({
    data: {
      boardId,
      name: input.name,
      // stage "done" and the isDone flag imply each other — keep them in lockstep.
      isDone: input.stage ? input.stage === "done" : input.isDone ?? false,
      stage: input.stage ?? (input.isDone ? "done" : null),
      position: (_max.position ?? -1) + 1,
    },
  });
  await logActivity({ actor, action: "column.created", boardId, meta: { columnId: column.id, name: column.name } });
  return serializeColumn(column);
}

export async function reorderBoardColumns(workspaceId: string, boardId: string, orderedIds: string[], actor: Actor) {
  const cols = await db.column.findMany({ where: { boardId }, select: { id: true } });
  const valid = new Set(cols.map((c) => c.id));
  if (orderedIds.length !== cols.length || orderedIds.some((id) => !valid.has(id)) || new Set(orderedIds).size !== orderedIds.length) {
    throw new HttpError(422, "orderedIds must contain every column of this board exactly once.");
  }
  await onMutation(actor, workspaceId);
  await db.$transaction(orderedIds.map((id, i) => db.column.update({ where: { id }, data: { position: i } })));
  await logActivity({ actor, action: "columns.reordered", boardId });
}

/**
 * Delete an EMPTY column. Refused while any card lives there, soft-deleted
 * ones included: the column's cascade would destroy tickets that were promised
 * a 30-day restore.
 */
export async function deleteBoardColumn(workspaceId: string, boardId: string, columnId: string, actor: Actor) {
  if ((await db.ticket.count({ where: { columnId } })) > 0) {
    throw new HttpError(422, "Move or delete this column's cards first (including any in the trash).", "column_not_empty");
  }
  if ((await db.column.count({ where: { boardId } })) <= 1) {
    throw new HttpError(422, "A board needs at least one column.", "last_column");
  }
  await onMutation(actor, workspaceId);
  const deleted = await db.column.delete({ where: { id: columnId } });
  await logActivity({ actor, action: "column.deleted", boardId, meta: { columnId, name: deleted.name } });
}

/**
 * Update a single column's editable fields (name, sub-states, done-flag, WIP
 * limit) from the agent API. Caller must have already asserted the column lives
 * in the board/workspace. Only the fields present in `input` are touched, so a
 * partial PATCH never clobbers the rest of the column. Returns the readback.
 */
export async function updateBoardColumn(
  workspaceId: string,
  boardId: string,
  columnId: string,
  input: { name?: string; isDone?: boolean; stage?: ColumnStage; wipLimit?: number | null; subStates?: string[] },
  actor: Actor,
) {
  await onMutation(actor, workspaceId);
  if (input.name !== undefined) {
    // SQLite's Prisma connector has no `mode: "insensitive"` filter, so compare
    // case-insensitively in JS over the board's other columns instead.
    const wanted = input.name.trim().toLowerCase();
    const siblings = await db.column.findMany({
      where: { boardId, id: { not: columnId } },
      select: { name: true },
    });
    if (siblings.some((c) => c.name.trim().toLowerCase() === wanted)) {
      throw new HttpError(409, "A column with that name already exists on this board.", "column_name_conflict");
    }
  }

  const before = await db.column.findUniqueOrThrow({ where: { id: columnId }, select: { isDone: true } });
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) data.name = input.name;
  applyColumnStageSync(data, input);
  if (input.wipLimit !== undefined) data.wipLimit = input.wipLimit;
  // subStates is the whole list for this column — normalized (trimmed, de-duped
  // case-insensitively, capped) before it's stored. Sending [] clears them.
  if (input.subStates !== undefined) data.subStates = stringifySubStates(input.subStates);

  const column = await db.column.update({ where: { id: columnId }, data });
  // Changing the band list can orphan tickets' sub-states — snap them back valid.
  if (input.subStates !== undefined) await reconcileColumnSubStates(columnId);
  // Its cards become done, or open again, along with the column.
  if (column.isDone !== before.isDone) {
    await db.ticket.updateMany({
      where: { columnId, completedAt: column.isDone ? null : { not: null } },
      data: { completedAt: column.isDone ? new Date() : null },
    });
  }
  await logActivity({
    actor,
    action: "column.updated",
    boardId: column.boardId,
    meta: { columnId, name: column.name, fields: Object.keys(data) },
  });
  return serializeColumn(column);
}

/**
 * Keep a column's semantic `stage` and its `isDone` flag (which drives
 * completion counting) in lockstep on update, whichever one the caller sends:
 *   - stage: "done"      → isDone true
 *   - stage: anything else → isDone false
 *   - isDone: true (no stage) → stage "done"
 *   - isDone: false (no stage) → clear a stored "done" stage (re-derive from name)
 */
export function applyColumnStageSync(
  data: Record<string, unknown>,
  input: { isDone?: boolean; stage?: ColumnStage },
) {
  if (input.stage !== undefined) {
    data.stage = input.stage;
    data.isDone = input.stage === "done";
  } else if (input.isDone !== undefined) {
    data.isDone = input.isDone;
    data.stage = input.isDone ? "done" : null;
  }
}

/** Toggle a board's public visibility; mints a stable publicId the first time. */
export async function setBoardPublic(boardId: string, isPublic: boolean) {
  const board = await db.board.findUnique({ where: { id: boardId }, select: { slug: true, publicId: true } });
  if (!board) throw new HttpError(404, "Board not found");
  const data: { isPublic: boolean; publicId?: string | null } = { isPublic };
  // Readable slug prefix + a high-entropy, mixed-case suffix so the URL can't be guessed.
  if (isPublic && !board.publicId) {
    data.publicId = `${board.slug}-${shortToken(16)}`;
  } else if (!isPublic) {
    // Retire the token on unshare so a leaked link stays dead — re-sharing mints
    // a fresh URL rather than silently reactivating the old one.
    data.publicId = null;
  }
  const updated = await db.board.update({
    where: { id: boardId },
    data,
    select: { id: true, isPublic: true, publicId: true },
  });
  return updated;
}

/** Read-only board payload for the public (no-auth) page. Returns null if not public. */
export async function getPublicBoard(publicId: string) {
  const board = await db.board.findUnique({
    where: { publicId },
    include: {
      labels: true,
      workspace: { select: { name: true } },
      columns: {
        orderBy: { position: "asc" },
        include: { tickets: { where: { deletedAt: null }, orderBy: { position: "asc" }, include: ticketInclude } },
      },
    },
  });
  // Archiving a board retires it everywhere — including its public URL.
  if (!board || !board.isPublic || board.archived) return null;

  const members = await db.workspaceMember.findMany({
    where: { workspaceId: board.workspaceId },
    include: { user: true },
  });
  const usersById = new Map<string, UserLite>(
    members.map((m) => [m.user.id, { id: m.user.id, name: m.user.name, avatarUrl: m.user.avatarUrl, avatarColor: m.user.avatarColor }]),
  );

  return {
    name: board.name,
    description: board.description,
    color: board.color,
    workspaceName: board.workspace.name,
    columns: board.columns.map((c) => ({
      id: c.id,
      name: c.name,
      isDone: c.isDone,
      stage: resolveColumnStage(c.stage, c.name, c.isDone),
      // Public page renders in array order, so done columns come back newest-completed first.
      tickets: orderColumnTickets(c.tickets, c.isDone, true).map((t) => serializePublicTicket(t, usersById)),
    })),
  };
}

export type PublicBoardData = NonNullable<Awaited<ReturnType<typeof getPublicBoard>>>;
