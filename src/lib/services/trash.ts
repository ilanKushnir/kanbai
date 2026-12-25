import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { boardWhereForContext, assertTicketAccess } from "@/lib/authz";
import { htmlToPlainText } from "@/lib/utils";
import { agentBoardWhere, agentNoteScope, assertAgentTicketAccess } from "@/lib/access";
import type { Agent, Prisma } from "@/generated/prisma";
import type { Context } from "@/lib/auth";

/** How long soft-deleted notes & tickets are kept before being purged for good. */
export const TRASH_DAYS = 30;

function cutoff() {
  return new Date(Date.now() - TRASH_DAYS * 86_400_000);
}

/** Hard-delete anything that has sat in the trash past the retention window. */
export async function purgeExpiredTrash() {
  const before = cutoff();
  await db.note.deleteMany({ where: { deletedAt: { lt: before } } });
  await db.ticket.deleteMany({ where: { deletedAt: { lt: before } } });
}

export type TrashList = {
  notes: { id: string; body: string; deletedAt: string }[];
  tickets: { id: string; title: string; number: number | null; board: string; boardSlug: string; deletedAt: string }[];
};

/** What sits in the trash; pass null to leave notes or tickets out. */
async function trashWhere(notesOf: Prisma.NoteWhereInput | null, board: Prisma.BoardWhereInput | null): Promise<TrashList> {
  await purgeExpiredTrash(); // opportunistic cleanup, no cron needed
  const since = cutoff();
  const [notes, tickets] = await Promise.all([
    notesOf
      ? db.note.findMany({
          where: { ...notesOf, deletedAt: { gte: since } },
          orderBy: { deletedAt: "desc" },
          select: { id: true, body: true, deletedAt: true },
        })
      : [],
    board
      ? db.ticket.findMany({
          where: { board, deletedAt: { gte: since } },
          orderBy: { deletedAt: "desc" },
          select: { id: true, title: true, number: true, deletedAt: true, board: { select: { name: true, slug: true } } },
        })
      : [],
  ]);
  return {
    notes: notes.map((n) => ({
      id: n.id,
      body: htmlToPlainText(n.body).slice(0, 200),
      deletedAt: n.deletedAt!.toISOString(),
    })),
    tickets: tickets.map((t) => ({
      id: t.id,
      title: t.title,
      number: t.number,
      board: t.board.name,
      boardSlug: t.board.slug,
      deletedAt: t.deletedAt!.toISOString(),
    })),
  };
}

/** Recently-deleted notes (the user's) and tickets (boards they can access). */
export const listTrash = (ctx: Context) => trashWhere({ userId: ctx.user.id }, boardWhereForContext(ctx));

async function ownNote(ctx: Context, id: string) {
  const n = await db.note.findUnique({ where: { id }, select: { userId: true } });
  if (!n || n.userId !== ctx.user.id) throw new HttpError(404, "Note not found");
}

// ── agent API ────────────────────────────────────────────────────────────────
// The same reach as everywhere else in the agent API: an owned agent gets its
// owner's notes and boards, a workspace-wide one the whole workspace. Restore
// only; permanent purge stays human-only.

export async function listTrashForAgent(agent: Agent, include: { notes: boolean; tickets: boolean }) {
  const userId = await agentNoteScope(agent);
  const notesOf = userId ? { userId } : { user: { workspaces: { some: { workspaceId: agent.workspaceId } } } };
  return trashWhere(include.notes ? notesOf : null, include.tickets ? await agentBoardWhere(agent) : null);
}

export async function restoreNoteForAgent(agent: Agent, id: string) {
  const n = await db.note.findUnique({ where: { id }, select: { userId: true, deletedAt: true } });
  const scope = await agentNoteScope(agent);
  if (!n || (scope && n.userId !== scope)) throw new HttpError(404, "Note not found");
  const member = await db.workspaceMember.findFirst({ where: { workspaceId: agent.workspaceId, userId: n.userId }, select: { id: true } });
  if (!member) throw new HttpError(404, "Note not found");
  if (!n.deletedAt) throw new HttpError(422, "Note is not in the trash", "not_deleted");
  await db.note.update({ where: { id }, data: { deletedAt: null } });
}

export async function restoreTicketForAgent(agent: Agent, id: string) {
  await assertAgentTicketAccess(agent, id, true, true);
  const restored = await db.ticket.updateMany({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null } });
  if (!restored.count) throw new HttpError(422, "Ticket is not in the trash", "not_deleted");
}

export async function restoreNote(ctx: Context, id: string) {
  await ownNote(ctx, id);
  await db.note.update({ where: { id }, data: { deletedAt: null } });
}
export async function purgeNote(ctx: Context, id: string) {
  await ownNote(ctx, id);
  await db.note.delete({ where: { id } });
}
export async function restoreTicket(ctx: Context, id: string) {
  await assertTicketAccess(ctx, id, true);
  await db.ticket.update({ where: { id }, data: { deletedAt: null } });
}
export async function purgeTicket(ctx: Context, id: string) {
  await assertTicketAccess(ctx, id, true);
  await db.ticket.delete({ where: { id } });
}
