import { handler, ok } from "@/lib/api";
import { requireAgent, requireScope } from "@/lib/agent-auth";
import { assertAgentBoardStructure } from "@/lib/access";
import { parse, readJson } from "@/lib/parse";
import { reorderColumnsV1Schema } from "@/lib/validation";
import { reorderBoardColumns } from "@/lib/services/boards";

export const dynamic = "force-dynamic";

/** Reorder the board's columns: `orderedIds` must list every column exactly once. */
export const POST = handler(
  async (req: Request, { params }: { params: Promise<{ boardId: string }> }) => {
    const agent = await requireAgent(req);
    requireScope(agent, "boards:write");
    const { boardId } = await params;
    await assertAgentBoardStructure(agent, boardId);
    const { orderedIds } = parse(reorderColumnsV1Schema, await readJson(req));

    await reorderBoardColumns(agent.workspaceId, boardId, orderedIds, { type: "agent", id: agent.id, name: agent.name });
    return ok({ ok: true });
  },
);
