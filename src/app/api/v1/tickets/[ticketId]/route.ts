import { handler, ok } from "@/lib/api";
import { requireAgent, requireScope } from "@/lib/agent-auth";
import { assertAgentTicketAccess } from "@/lib/access";
import { parse, readJson } from "@/lib/parse";
import { updateTicketSchema } from "@/lib/validation";
import { updateTicket, deleteTicket } from "@/lib/services/tickets";
import { db } from "@/lib/db";
import { ticketInclude, serializeTicket } from "@/lib/serialize";
import { HttpError } from "@/lib/api";

export const dynamic = "force-dynamic";

export const GET = handler(
  async (req: Request, { params }: { params: Promise<{ ticketId: string }> }) => {
    const agent = await requireAgent(req);
    requireScope(agent, "tickets:read");
    const { ticketId } = await params;
    await assertAgentTicketAccess(agent, ticketId);
    const ticket = await db.ticket.findUnique({ where: { id: ticketId }, include: ticketInclude });
    if (!ticket) throw new HttpError(404, "Ticket not found");
    return ok({ ticket: serializeTicket(ticket) });
  },
);

export const PATCH = handler(
  async (req: Request, { params }: { params: Promise<{ ticketId: string }> }) => {
    const agent = await requireAgent(req);
    requireScope(agent, "tickets:write");
    const { ticketId } = await params;
    await assertAgentTicketAccess(agent, ticketId, true);
    const input = parse(updateTicketSchema, await readJson(req));
    const ticket = await updateTicket(ticketId, input, { type: "agent", id: agent.id, name: agent.name });
    return ok({ ticket });
  },
);

/** Soft-delete: the ticket moves to the trash and is restorable for 30 days
 *  (POST /api/v1/trash with { action: "restore", type: "ticket", id }). */
export const DELETE = handler(
  async (req: Request, { params }: { params: Promise<{ ticketId: string }> }) => {
    const agent = await requireAgent(req);
    requireScope(agent, "tickets:write");
    const { ticketId } = await params;
    await assertAgentTicketAccess(agent, ticketId, true);
    await deleteTicket(ticketId, { type: "agent", id: agent.id, name: agent.name });
    return ok({ ok: true, restorableFor: "30 days" });
  },
);
