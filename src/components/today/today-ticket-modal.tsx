"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { TicketModal } from "@/components/board/ticket-modal";
import { api } from "@/lib/client-api";
import { useUndoDone } from "@/components/board/use-undo-done";
import type { SerializedTicket } from "@/lib/serialize";

/** The board ticket modal, opened via ?ticket=… on Today or Plan and closed back to that page. */
export function TodayTicketModal({
  ticket,
  columns,
  labels,
  agents,
  members,
  currentUser,
  returnTo = "/today",
}: Pick<React.ComponentProps<typeof TicketModal>, "ticket" | "columns" | "labels" | "agents" | "members" | "currentUser"> & { returnTo?: string }) {
  const router = useRouter();
  const [current, setCurrent] = React.useState(ticket);
  const offerUndo = useUndoDone(setCurrent);

  function close() {
    router.replace(returnTo, { scroll: false });
    router.refresh();
  }

  async function moveToDone({ completeSubtasks }: { completeSubtasks: boolean }) {
    const doneColumn = columns.find((c) => c.isDone);
    if (!doneColumn) throw new Error("This board has no Done column.");
    const subState = doneColumn.subStates[0] ?? null;
    const { ticket: next } = await api<{ ticket: SerializedTicket }>(`/api/tickets/${current.id}/move`, {
      body: { columnId: doneColumn.id, position: 0, subState, completeSubtasks },
    });
    return next;
  }

  return (
    <TicketModal
      ticket={current}
      columns={columns}
      labels={labels}
      agents={agents}
      members={members}
      currentUser={currentUser}
      onClose={close}
      onUpdated={setCurrent}
      onDeleted={close}
      onMoveToDone={moveToDone}
      onDoneComplete={(before) => {
        offerUndo(before);
        router.refresh();
      }}
    />
  );
}
