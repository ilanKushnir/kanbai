import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { ticketInclude, serializeTicket } from "@/lib/serialize";
import { onMutation } from "@/lib/snapshots";
import type { Actor } from "./tickets";

/**
 * Subtasks — a persistent, ordered checklist inside a ticket. Every mutation
 * returns `{ subtask, ticket }`: the touched row (null after a delete) plus the
 * full serialized ticket (subtasks included) so callers can swap their ticket
 * state in one go.
 */

export type SerializedSubtask = {
  id: string;
  title: string;
  completed: boolean;
  position: number;
  createdAt: string;
};

export type SubtaskResult = {
  subtask: SerializedSubtask | null;
  ticket: ReturnType<typeof serializeTicket>;
};

async function ticketCtx(ticketId: string) {
  const ticket = await db.ticket.findUnique({
    where: { id: ticketId },
    select: { id: true, title: true, boardId: true, deletedAt: true, board: { select: { workspaceId: true } } },
  });
  if (!ticket || ticket.deletedAt) throw new HttpError(404, "Ticket not found");
  return { id: ticket.id, title: ticket.title, boardId: ticket.boardId, workspaceId: ticket.board.workspaceId };
}

/** The subtask must belong to the ticket named in the route (404 otherwise). */
async function loadSubtaskOf(ticketId: string, subtaskId: string) {
  const subtask = await db.subtask.findUnique({ where: { id: subtaskId } });
  if (!subtask || subtask.ticketId !== ticketId) throw new HttpError(404, "Subtask not found");
  return subtask;
}

function serializeSubtask(s: { id: string; title: string; completed: boolean; position: number; createdAt: Date }): SerializedSubtask {
  return { id: s.id, title: s.title, completed: s.completed, position: s.position, createdAt: s.createdAt.toISOString() };
}

async function serializedTicket(ticketId: string) {
  const t = await db.ticket.findUnique({ where: { id: ticketId }, include: ticketInclude });
  if (!t) throw new HttpError(404, "Ticket not found");
  return serializeTicket(t);
}

async function finish(
  action: string,
  ticket: { id: string; title: string; boardId: string; workspaceId: string },
  actor: Actor,
  subtaskId: string | null,
  meta?: Record<string, unknown>,
): Promise<SubtaskResult> {
  const serialized = await serializedTicket(ticket.id);
  await logActivity({ actor, action, boardId: ticket.boardId, ticketId: ticket.id, meta: { ticketTitle: ticket.title, ...meta } });
  const subtask = subtaskId ? serialized.subtasks.find((s) => s.id === subtaskId) ?? null : null;
  return { subtask, ticket: serialized };
}

export async function createSubtask(ticketId: string, title: string, actor: Actor, id?: string): Promise<SubtaskResult> {
  const ticket = await ticketCtx(ticketId);
  if (id) {
    // Idempotent retry (offline outbox): the same client id answers with the row already made.
    const existing = await db.subtask.findUnique({ where: { id } });
    if (existing) {
      if (existing.ticketId !== ticketId) throw new HttpError(409, "Id already in use");
      const serialized = await serializedTicket(ticketId);
      return { subtask: serialized.subtasks.find((s) => s.id === id) ?? null, ticket: serialized };
    }
  }
  await onMutation(actor, ticket.workspaceId);
  const last = await db.subtask.findFirst({
    where: { ticketId },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const row = await db.subtask.create({
    data: {
      ...(id ? { id } : {}),
      ticketId,
      title,
      position: (last?.position ?? -1) + 1,
      createdByType: actor.type === "agent" ? "agent" : "user",
      createdById: actor.id ?? null,
    },
  });
  return finish("subtask.created", ticket, actor, row.id, { title });
}

/** Several at once, appended in order (an agent breaking a ticket down). */
export async function createSubtasks(ticketId: string, titles: string[], actor: Actor): Promise<SubtaskResult> {
  let result: SubtaskResult | null = null;
  for (const title of titles) result = await createSubtask(ticketId, title, actor);
  return { subtask: null, ticket: result!.ticket };
}

export async function updateSubtask(
  ticketId: string,
  subtaskId: string,
  input: { title?: string; completed?: boolean },
  actor: Actor,
): Promise<SubtaskResult> {
  const ticket = await ticketCtx(ticketId);
  const subtask = await loadSubtaskOf(ticketId, subtaskId);
  await onMutation(actor, ticket.workspaceId);
  await db.subtask.update({
    where: { id: subtaskId },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.completed !== undefined ? { completed: input.completed } : {}),
    },
  });
  const action =
    input.completed === undefined ? "subtask.updated" : input.completed ? "subtask.completed" : "subtask.reopened";
  return finish(action, ticket, actor, subtaskId, { title: input.title ?? subtask.title });
}

export async function deleteSubtask(ticketId: string, subtaskId: string, actor: Actor): Promise<SubtaskResult> {
  const ticket = await ticketCtx(ticketId);
  const subtask = await loadSubtaskOf(ticketId, subtaskId);
  await onMutation(actor, ticket.workspaceId);
  await db.subtask.delete({ where: { id: subtaskId } });
  // Close the position gap so orderedIds-based reorders stay dense.
  const rest = await db.subtask.findMany({
    where: { ticketId },
    orderBy: { position: "asc" },
    select: { id: true, position: true },
  });
  await db.$transaction(
    rest
      .map((s, idx) => ({ s, idx }))
      .filter(({ s, idx }) => s.position !== idx)
      .map(({ s, idx }) => db.subtask.update({ where: { id: s.id }, data: { position: idx } })),
  );
  const result = await finish("subtask.deleted", ticket, actor, null, { title: subtask.title });
  return { ...result, subtask: { ...serializeSubtask(subtask), position: -1 } };
}

/**
 * Reorder the ticket's subtasks to match `orderedIds`. Ids must be exactly the
 * ticket's current subtasks (any order) — a stale or partial list is a 422 so
 * two racing clients can't silently drop items.
 */
export async function reorderSubtasks(ticketId: string, orderedIds: string[], actor: Actor): Promise<SubtaskResult> {
  const ticket = await ticketCtx(ticketId);
  const current = await db.subtask.findMany({ where: { ticketId }, select: { id: true } });
  const currentIds = new Set(current.map((s) => s.id));
  if (orderedIds.length !== currentIds.size || orderedIds.some((id) => !currentIds.has(id))) {
    throw new HttpError(422, "orderedIds must contain exactly this ticket's subtask ids");
  }
  await onMutation(actor, ticket.workspaceId);
  await db.$transaction(
    orderedIds.map((id, position) => db.subtask.update({ where: { id }, data: { position } })),
  );
  return finish("subtask.reordered", ticket, actor, null);
}
