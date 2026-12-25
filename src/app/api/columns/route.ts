import { handler, created } from "@/lib/api";
import { getCurrentContext } from "@/lib/auth";
import { assertBoardAccess } from "@/lib/authz";
import { parse, readJson } from "@/lib/parse";
import { createColumnSchema } from "@/lib/validation";
import { createBoardColumn } from "@/lib/services/boards";

export const POST = handler(async (req: Request) => {
  const ctx = await getCurrentContext();
  const { boardId, ...input } = parse(createColumnSchema, await readJson(req));
  await assertBoardAccess(ctx, boardId, true);
  const actor = { type: "user" as const, id: ctx.user.id, name: ctx.user.name };
  return created({ column: await createBoardColumn(ctx.workspace.id, boardId, input, actor) });
});
