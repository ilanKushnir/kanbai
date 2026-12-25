import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import type { UserLite } from "@/lib/serialize";
import type { Actor } from "./tickets";

/**
 * Board-level sharing, layered on the existing workspace model:
 *   - workspace owners/admins ("managers") implicitly access every board;
 *   - plain members access only boards with a BoardAccess grant (view | edit).
 * This service lists a board's effective members and edits member grants.
 */

export type BoardMember = {
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  avatarColor: string | null;
  role: "owner" | "admin" | "member";
  /** Managers can't be revoked per-board — their access comes from the role. */
  implicit: boolean;
  /** Explicit grant level for plain members; null = no access. */
  level: "view" | "edit" | null;
};

/** Every workspace member with their effective access to this board (including "no access"). */
export async function listBoardMembers(boardId: string): Promise<BoardMember[]> {
  const board = await db.board.findUnique({ where: { id: boardId }, select: { workspaceId: true } });
  if (!board) throw new HttpError(404, "Board not found");
  const members = await db.workspaceMember.findMany({
    where: { workspaceId: board.workspaceId },
    include: { user: { select: { id: true, name: true, email: true, avatarUrl: true, avatarColor: true } } },
    orderBy: { user: { name: "asc" } },
  });
  const grants = await db.boardAccess.findMany({ where: { boardId }, select: { userId: true, level: true } });
  const levelByUser = new Map(grants.map((g) => [g.userId, g.level as "view" | "edit"]));

  return members.map((m) => {
    const role = m.role as BoardMember["role"];
    const implicit = role === "owner" || role === "admin";
    return {
      userId: m.user.id,
      name: m.user.name,
      email: m.user.email,
      avatarUrl: m.user.avatarUrl,
      avatarColor: m.user.avatarColor,
      role,
      implicit,
      level: implicit ? "edit" : levelByUser.get(m.user.id) ?? null,
    };
  });
}

/** Everyone in a workspace, as little of them as a card needs. */
export async function workspaceUsers(workspaceId: string) {
  const members = await db.workspaceMember.findMany({
    where: { workspaceId },
    select: { user: { select: { id: true, name: true, avatarUrl: true, avatarColor: true } } },
  });
  return new Map<string, UserLite>(members.map(({ user }) => [user.id, user]));
}

/** The users a ticket on this board can be assigned to: managers + granted members. */
export async function boardAssigneeUsers(boardId: string) {
  const board = await db.board.findUnique({ where: { id: boardId }, select: { id: true, workspaceId: true } });
  if (!board) throw new HttpError(404, "Board not found");
  return (await assigneeUsersByBoard([board])).get(boardId)!;
}

/** The same for many boards at once, in two queries. */
export async function assigneeUsersByBoard(boards: { id: string; workspaceId: string }[]) {
  const [members, grants] = await Promise.all([
    db.workspaceMember.findMany({
      where: { workspaceId: { in: [...new Set(boards.map((b) => b.workspaceId))] } },
      select: { workspaceId: true, role: true, user: { select: { id: true, name: true, avatarUrl: true, avatarColor: true } } },
      orderBy: { user: { name: "asc" } },
    }),
    db.boardAccess.findMany({ where: { boardId: { in: boards.map((b) => b.id) } }, select: { boardId: true, userId: true } }),
  ]);
  const granted = new Set(grants.map((g) => `${g.boardId} ${g.userId}`));
  return new Map(
    boards.map((b) => [
      b.id,
      members
        .filter((m) => m.workspaceId === b.workspaceId && (m.role !== "member" || granted.has(`${b.id} ${m.user.id}`)))
        .map((m) => m.user),
    ]),
  );
}

/**
 * Grant, change, or revoke (level: null) a member's access to one board.
 * Managers are implicit and can't be edited here; the target must belong to
 * the board's workspace.
 */
export async function setBoardMemberAccess(
  boardId: string,
  userId: string,
  level: "view" | "edit" | null,
  actor: Actor,
) {
  const board = await db.board.findUnique({ where: { id: boardId }, select: { workspaceId: true } });
  if (!board) throw new HttpError(404, "Board not found");
  const membership = await db.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: board.workspaceId, userId } },
    select: { role: true },
  });
  if (!membership) throw new HttpError(422, "That user is not a member of this workspace");
  if (membership.role === "owner" || membership.role === "admin") {
    throw new HttpError(422, "Owners and admins already have access to every board", "implicit_access");
  }

  if (level === null) {
    await db.boardAccess.deleteMany({ where: { boardId, userId } });
  } else {
    await db.boardAccess.upsert({
      where: { boardId_userId: { boardId, userId } },
      update: { level },
      create: { boardId, userId, level },
    });
  }
  await logActivity({
    actor,
    action: level === null ? "board.access_revoked" : "board.access_granted",
    boardId,
    meta: { userId, level },
  });
}

/**
 * Share a board with an existing account by email, in one step: they join the
 * workspace as a member (if they aren't in it yet) and get the grant now — no
 * link to pass around and accept. Owners/admins already see every board, so
 * for them this only confirms access. Never creates accounts.
 */
export async function shareBoardByEmail(boardId: string, email: string, level: "view" | "edit", actor: Actor) {
  const board = await db.board.findUnique({ where: { id: boardId }, select: { workspaceId: true } });
  if (!board) throw new HttpError(404, "Board not found");
  const user = await db.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true, name: true, status: true } });
  if (!user || user.status !== "active") {
    throw new HttpError(422, "No KanbAi account uses that email. A system admin can create one from Admin → Invites.", "unknown_email");
  }
  const membership = await db.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: board.workspaceId, userId: user.id } },
    select: { role: true },
  });
  if (!membership) {
    await db.workspaceMember.create({ data: { workspaceId: board.workspaceId, userId: user.id, role: "member" } });
  } else if (membership.role === "owner" || membership.role === "admin") {
    return { userId: user.id, name: user.name, implicit: true };
  }
  await setBoardMemberAccess(boardId, user.id, level, actor);
  return { userId: user.id, name: user.name, implicit: false };
}
