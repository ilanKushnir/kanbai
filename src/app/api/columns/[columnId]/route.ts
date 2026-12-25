import { handler, ok } from "@/lib/api";
import { getCurrentContext } from "@/lib/auth";
import { assertColumnAccess } from "@/lib/authz";
import { parse, readJson } from "@/lib/parse";
import { updateColumnSchema } from "@/lib/validation";
import { deleteBoardColumn, updateBoardColumn } from "@/lib/services/boards";

type Ctx = { params: Promise<{ columnId: string }> };

/** The column's board, once the signed-in user may edit it. */
async function editable(params: Ctx["params"]) {
  const ctx = await getCurrentContext();
  const { columnId } = await params;
  const boardId = await assertColumnAccess(ctx, columnId, true);
  return { columnId, boardId, workspaceId: ctx.workspace.id, actor: { type: "user" as const, id: ctx.user.id, name: ctx.user.name } };
}

export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const { columnId, boardId, workspaceId, actor } = await editable(params);
  const input = parse(updateColumnSchema, await readJson(req));
  return ok({ column: await updateBoardColumn(workspaceId, boardId, columnId, input, actor) });
});

export const DELETE = handler(async (_req: Request, { params }: Ctx) => {
  const { columnId, boardId, workspaceId, actor } = await editable(params);
  await deleteBoardColumn(workspaceId, boardId, columnId, actor);
  return ok({ ok: true });
});
