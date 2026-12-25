import { handler, ok, created } from "@/lib/api";
import { requireAgent, requireScope } from "@/lib/agent-auth";
import { assertAgentBoardAccess, assertAgentBoardStructure } from "@/lib/access";
import { parse, readJson } from "@/lib/parse";
import { createColumnV1Schema } from "@/lib/validation";
import { createBoardColumn, serializeColumn } from "@/lib/services/boards";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ boardId: string }> };

/** List the board's columns in order. */
export const GET = handler(async (req: Request, { params }: Ctx) => {
  const agent = await requireAgent(req);
  requireScope(agent, "boards:read");
  const { boardId } = await params;
  await assertAgentBoardAccess(agent, boardId);
  const columns = await db.column.findMany({ where: { boardId }, orderBy: { position: "asc" } });
  return ok({ columns: columns.map(serializeColumn) });
});

/** Add a column to an existing board (appended at the end). */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const agent = await requireAgent(req);
  requireScope(agent, "boards:write");
  const { boardId } = await params;
  await assertAgentBoardStructure(agent, boardId);
  const input = parse(createColumnV1Schema, await readJson(req));
  const actor = { type: "agent" as const, id: agent.id, name: agent.name };
  return created({ column: await createBoardColumn(agent.workspaceId, boardId, input, actor) });
});
