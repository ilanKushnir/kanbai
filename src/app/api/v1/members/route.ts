import { handler, ok, created } from "@/lib/api";
import { requireAgent, requireScope } from "@/lib/agent-auth";
import { agentHasManagerAuthority } from "@/lib/access";
import { parse, readJson } from "@/lib/parse";
import { createMemberV1Schema } from "@/lib/validation";
import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";

export const dynamic = "force-dynamic";

/** An agent may only manage/list members with workspace-manager authority (no
 *  owner, or an owner/admin owner). Blocks an agent owned by a plain member from
 *  enumerating members or escalating roles. */
async function assertMemberAuthority(agent: { workspaceId: string; ownerUserId?: string | null }) {
  if (!(await agentHasManagerAuthority(agent))) {
    throw new HttpError(403, "This agent is scoped to a single member and can't manage workspace members.", "agent_not_manager");
  }
}

/** List workspace members (so a migration can map assignees by email). */
export const GET = handler(async (req: Request) => {
  const agent = await requireAgent(req);
  requireScope(agent, "members:read");
  await assertMemberAuthority(agent);
  const members = await db.workspaceMember.findMany({
    where: { workspaceId: agent.workspaceId },
    include: { user: { select: { id: true, email: true, name: true } } },
  });
  return ok({
    members: members.map((m) => ({ userId: m.user.id, email: m.user.email, name: m.user.name, role: m.role })),
  });
});

/** Add an EXISTING user to this workspace by email (never creates accounts). */
export const POST = handler(async (req: Request) => {
  const agent = await requireAgent(req);
  requireScope(agent, "members:write");
  await assertMemberAuthority(agent);
  const input = parse(createMemberV1Schema, await readJson(req));
  const email = input.email.toLowerCase();

  const user = await db.user.findUnique({ where: { email } });
  if (!user) {
    throw new HttpError(
      422,
      "No KanbAi account uses that email. Only a system admin can invite new accounts (system invite).",
      "unknown_email",
    );
  }

  // Adding someone who is already here can only raise them; PATCH lowers a role.
  const current = await db.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: agent.workspaceId, userId: user.id } },
    select: { role: true },
  });
  await db.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: agent.workspaceId, userId: user.id } },
    update: input.role === "admin" && current?.role === "member" ? { role: "admin" } : {},
    create: { workspaceId: agent.workspaceId, userId: user.id, role: input.role ?? "member" },
  });

  if (input.boardAccess?.length) {
    for (const a of input.boardAccess) {
      const board = await db.board.findUnique({ where: { id: a.boardId }, select: { workspaceId: true } });
      if (!board || board.workspaceId !== agent.workspaceId) continue;
      await db.boardAccess.upsert({
        where: { boardId_userId: { boardId: a.boardId, userId: user.id } },
        update: { level: a.level },
        create: { boardId: a.boardId, userId: user.id, level: a.level },
      });
    }
  }

  return created({ userId: user.id, email: user.email });
});
