import { handler, ok } from "@/lib/api";
import { getCurrentContext } from "@/lib/auth";
import { assertBoardAccess } from "@/lib/authz";
import { parse, readJson } from "@/lib/parse";
import { reorderColumnsSchema } from "@/lib/validation";
import { reorderBoardColumns } from "@/lib/services/boards";

export const POST = handler(async (req: Request) => {
  const ctx = await getCurrentContext();
  const { boardId, orderedIds } = parse(reorderColumnsSchema, await readJson(req));
  await assertBoardAccess(ctx, boardId, true);
  await reorderBoardColumns(ctx.workspace.id, boardId, orderedIds, { type: "user", id: ctx.user.id, name: ctx.user.name });
  return ok({ ok: true });
});
