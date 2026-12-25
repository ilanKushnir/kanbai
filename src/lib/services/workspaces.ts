import { db } from "@/lib/db";
import { slugify } from "./boards";

export async function uniqueWorkspaceSlug(base: string): Promise<string> {
  const root = slugify(base) || "workspace";
  let slug = root;
  let i = 1;
  while (await db.workspace.findUnique({ where: { slug } })) {
    i++;
    slug = `${root}-${i}`;
  }
  return slug;
}

/** Take someone out of a workspace: their grants go, and so does any open invite that would let them straight back in. */
export async function removeMember(workspaceId: string, userId: string) {
  const { email } = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
  await db.$transaction([
    db.boardAccess.deleteMany({ where: { userId, board: { workspaceId } } }),
    db.invite.updateMany({ where: { workspaceId, email, kind: "workspace", status: "pending" }, data: { status: "revoked" } }),
    db.workspaceMember.delete({ where: { workspaceId_userId: { workspaceId, userId } } }),
  ]);
}

/** Create a new workspace owned by the user (with an owner membership). */
export async function createWorkspaceForUser(userId: string, name: string, fixedSlug?: string) {
  const slug = fixedSlug ?? (await uniqueWorkspaceSlug(name));
  return db.workspace.create({
    data: {
      name,
      slug,
      ownerId: userId,
      members: { create: { userId, role: "owner" } },
    },
  });
}
