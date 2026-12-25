import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getContext } from "@/lib/auth";
import { boardWhereForContext } from "@/lib/authz";
import { listNotesForUser } from "@/lib/services/notes";
import { isTaskNote, loadTicketModal, loadTaskBoards, ticketRowSelect, toNoteRow } from "@/lib/services/task-rows";
import { parseUserSettings } from "@/lib/user-settings";
import { addDays, startOfDay, ymd } from "@/lib/notes-schedule";
import { PlanView } from "@/components/plan/plan-view";
import { TodayTicketModal } from "@/components/today/today-ticket-modal";

export const metadata: Metadata = { title: "Plan" };
export const dynamic = "force-dynamic";

/** How far back finished work stays visible on the calendar. */
const HISTORY_DAYS = 120;

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  const sp = await searchParams;
  const ctx = await getContext();
  const { weekStartsOn, calendarFeeds } = parseUserSettings(ctx.user.settings);
  const boardWhere = boardWhereForContext(ctx);
  const since = addDays(startOfDay(new Date()), -HISTORY_DAYS);

  const [{ boards, usersById, toRow }, ticketRows, notes, agents] = await Promise.all([
    loadTaskBoards(ctx.workspace.id, boardWhere),
    // Open tickets (dated or not — undated ones are what the tray plans), plus
    // recently finished dated ones so past days still show what got done.
    db.ticket.findMany({
      where: {
        board: boardWhere,
        deletedAt: null,
        OR: [{ column: { isDone: false } }, { dueDate: { gte: since } }],
      },
      select: ticketRowSelect,
      orderBy: [{ dueDate: "asc" }, { position: "asc" }],
    }),
    listNotesForUser(ctx.user.id),
    db.agent.findMany({
      where: { workspaceId: ctx.workspace.id, status: "active" },
      select: { id: true, name: true, color: true, kind: true, ownerUserId: true, ownerUser: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const tickets = ticketRows.map(toRow);
  const sinceYmd = ymd(since);
  const tasks = notes.filter((n) => isTaskNote(n) && (n.doneOn == null || n.doneOn >= sinceYmd)).map(toNoteRow);

  const modal = await loadTicketModal(sp.ticket, boardWhere, usersById);

  return (
    <>
      <PlanView
        tasks={tasks}
        tickets={tickets}
        boards={boards}
        feeds={calendarFeeds.map((f) => ({ id: f.id, name: f.name, color: f.color }))}
        weekStartsOn={weekStartsOn}
        initialNow={new Date().toISOString()}
      />
      {modal && (
        <TodayTicketModal
          ticket={modal.ticket}
          columns={modal.columns}
          labels={modal.labels}
          agents={agents.map(({ ownerUser, ...a }) => ({ ...a, ownerName: ownerUser?.name ?? null }))}
          members={modal.members}
          currentUser={{ id: ctx.user.id, name: ctx.user.name }}
          returnTo="/plan"
        />
      )}
    </>
  );
}
