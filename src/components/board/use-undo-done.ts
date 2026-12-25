"use client";

import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import type { SerializedTicket } from "@/lib/serialize";

/** Take back a "done": the ticket returns to where it was, and the subtasks ticked along with it open again. */
async function reopen(before: SerializedTicket): Promise<SerializedTicket> {
  let { ticket } = await api<{ ticket: SerializedTicket }>(`/api/tickets/${before.id}/move`, {
    body: { columnId: before.columnId, position: before.position, subState: before.subState },
  });
  for (const s of before.subtasks) {
    if (s.completed || !ticket.subtasks.some((now) => now.id === s.id && now.completed)) continue;
    ({ ticket } = await api<{ ticket: SerializedTicket }>(`/api/tickets/${before.id}/subtasks/${s.id}`, { method: "PATCH", body: { completed: false } }));
  }
  return ticket;
}

/** Say a ticket is done, with an Undo. Call it with the ticket as it was before. */
export function useUndoDone(onReopened: (ticket: SerializedTicket) => void) {
  const { toast } = useToast();
  const router = useRouter();
  return (before: SerializedTicket) =>
    toast({
      title: "Done",
      description: before.title,
      variant: "success",
      actionLabel: "Undo",
      duration: 7000,
      onAction: () =>
        void reopen(before)
          .then(onReopened)
          .catch(() => toast({ title: "Couldn't undo", variant: "error" }))
          .finally(() => router.refresh()),
    });
}
