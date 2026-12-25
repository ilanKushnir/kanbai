import { handler, ok } from "@/lib/api";
import { requireAgent, requireScope } from "@/lib/agent-auth";
import { assertAgentBoardAccess, assertAgentBoardStructure, assertColumnInBoard } from "@/lib/access";
import { parse, readJson } from "@/lib/parse";
import { updateBoardColumnV1Schema } from "@/lib/validation";
import { deleteBoardColumn, serializeColumn, updateBoardColumn } from "@/lib/services/boards";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ boardId: string; columnId: string }> };

/** Read one column (name, stage, done-flag, WIP limit, sub-states). */
export const GET = handler(async (req: Request, { params }: Ctx) => {
  const agent = await requireAgent(req);
  requireScope(agent, "boards:read");
  const { boardId, columnId } = await params;
  await assertAgentBoardAccess(agent, boardId);
  await assertColumnInBoard(columnId, boardId);

  return ok({ column: serializeColumn(await db.column.findUniqueOrThrow({ where: { id: columnId } })) });
});

/** Rename a column and/or set its stage, sub-states, done-flag, or WIP limit. */
export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const agent = await requireAgent(req);
  requireScope(agent, "boards:write");
  const { boardId, columnId } = await params;
  await assertAgentBoardStructure(agent, boardId);
  await assertColumnInBoard(columnId, boardId);

  const input = parse(updateBoardColumnV1Schema, await readJson(req));
  const column = await updateBoardColumn(agent.workspaceId, boardId, columnId, input, {
    type: "agent",
    id: agent.id,
    name: agent.name,
  });
  return ok({ column });
});

/** Delete an EMPTY column (see deleteBoardColumn). */
export const DELETE = handler(async (req: Request, { params }: Ctx) => {
  const agent = await requireAgent(req);
  requireScope(agent, "boards:write");
  const { boardId, columnId } = await params;
  await assertAgentBoardStructure(agent, boardId);
  await assertColumnInBoard(columnId, boardId);

  await deleteBoardColumn(agent.workspaceId, boardId, columnId, { type: "agent", id: agent.id, name: agent.name });
  return ok({ ok: true });
});
