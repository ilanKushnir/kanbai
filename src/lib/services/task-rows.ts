import type { Prisma } from "@/generated/prisma";
import { db } from "@/lib/db";
import { ticketAssignees, ticketInclude, serializeTicket, type UserLite } from "@/lib/serialize";
import { parseSubStates } from "@/lib/substates";
import { assigneeUsersByBoard, boardAssigneeUsers, workspaceUsers } from "./board-members";
import type { serializeNote } from "./notes";
import { toTodayAssignee, type TodayBoard, type TodayNote, type TodayTicket } from "@/lib/today-model";

/** The rows Today and Plan render: tickets with their board, notes as tasks. */

/** Only what a row shows: comments are counted, not loaded, and the description stays behind. */
export const ticketRowSelect = {
  id: true,
  title: true,
  number: true,
  priority: true,
  dueDate: true,
  columnId: true,
  subState: true,
  completedAt: true,
  createdByType: true,
  createdAt: true,
  assigneeType: true,
  assigneeUserId: true,
  agent: ticketInclude.agent,
  assignees: ticketInclude.assignees,
  labels: ticketInclude.labels,
  subtasks: { orderBy: { position: "asc" as const }, select: { id: true, title: true, completed: true } },
  column: { select: { name: true, isDone: true } },
  board: { select: { id: true, slug: true, name: true, color: true } },
  _count: { select: { comments: true } },
} satisfies Prisma.TicketSelect;

type TicketRowSource = Prisma.TicketGetPayload<{ select: typeof ticketRowSelect }>;

/** The boards around the list, who can take their tickets, and how a ticket becomes a row. */
export async function loadTaskBoards(workspaceId: string, boardWhere: Prisma.BoardWhereInput) {
  const [usersById, rows] = await Promise.all([
    workspaceUsers(workspaceId),
    db.board.findMany({
      where: boardWhere,
      orderBy: { position: "asc" },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        slug: true,
        color: true,
        columns: { orderBy: { position: "asc" }, select: { id: true, name: true, isDone: true, stage: true } },
      },
    }),
  ]);
  const people = await assigneeUsersByBoard(rows);
  const boards: TodayBoard[] = rows.map(({ id, name, slug, color, columns }) => ({ id, name, slug, color, columns, people: people.get(id) }));
  const doneColumns = new Map(rows.map((b) => [b.id, b.columns.find((c) => c.isDone)?.id ?? null]));

  const toRow = (t: TicketRowSource): TodayTicket => ({
    id: t.id,
    title: t.title,
    number: t.number,
    priority: t.priority,
    dueDate: t.dueDate?.toISOString() ?? null,
    columnId: t.columnId,
    columnName: t.column?.name ?? "",
    subState: t.subState,
    completedAt: t.completedAt?.toISOString() ?? null,
    isDone: t.column?.isDone ?? false,
    board: { ...t.board, doneColumnId: doneColumns.get(t.board.id) ?? null },
    labels: t.labels.map(({ label }) => ({ id: label.id, name: label.name, color: label.color })),
    subtasks: t.subtasks,
    assignees: ticketAssignees(t, usersById).map(toTodayAssignee),
    commentCount: t._count.comments,
    createdByType: t.createdByType,
    createdAt: t.createdAt.toISOString(),
  });
  return { boards, usersById, toRow };
}

/** Only live captures are tasks: sorted (promoted) and archived notes are not. */
export function isTaskNote(n: { status: string }) {
  return n.status === "inbox";
}

export function toNoteRow(n: ReturnType<typeof serializeNote>): TodayNote {
  return {
    id: n.id,
    body: n.body,
    status: n.status,
    scheduledDay: n.scheduledDay,
    doneOn: n.doneOn,
    priority: n.priority,
    position: n.position,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    ticket: n.ticket,
    subtasks: n.subtasks,
  };
}

/** What the ?ticket= modal needs, or null when the ticket isn't visible to this user. */
export async function loadTicketModal(ticketId: string | undefined, boardWhere: Prisma.BoardWhereInput, usersById: Map<string, UserLite>) {
  if (!ticketId) return null;
  const ticket = await db.ticket.findFirst({ where: { id: ticketId, deletedAt: null, board: boardWhere }, include: ticketInclude });
  if (!ticket) return null;
  const [board, members] = await Promise.all([
    db.board.findFirst({
      where: { id: ticket.boardId },
      select: {
        columns: { orderBy: { position: "asc" }, select: { id: true, name: true, isDone: true, subStates: true } },
        labels: { orderBy: { name: "asc" }, select: { id: true, name: true, color: true } },
      },
    }),
    boardAssigneeUsers(ticket.boardId),
  ]);
  if (!board) return null;
  return {
    ticket: serializeTicket(ticket, usersById),
    columns: board.columns.map((c) => ({ ...c, subStates: parseSubStates(c.subStates) })),
    labels: board.labels,
    members,
  };
}
