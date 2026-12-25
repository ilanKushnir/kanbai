import { api } from "@/lib/client-api";
import type { SerializedTicket } from "@/lib/serialize";

/** Take back a "done": the ticket returns to where it was, and the subtasks ticked along with it open again. */
export async function undoDone(before: SerializedTicket): Promise<SerializedTicket> {
  let { ticket } = await api<{ ticket: SerializedTicket }>(`/api/tickets/${before.id}/move`, {
    body: { columnId: before.columnId, position: before.position, subState: before.subState },
  });
  for (const s of before.subtasks) {
    if (s.completed || !ticket.subtasks.some((now) => now.id === s.id && now.completed)) continue;
    ({ ticket } = await api<{ ticket: SerializedTicket }>(`/api/tickets/${before.id}/subtasks/${s.id}`, { method: "PATCH", body: { completed: false } }));
  }
  return ticket;
}
