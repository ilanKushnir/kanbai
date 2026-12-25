"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { TicketModal } from "@/components/board/ticket-modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";
import { undoDone } from "@/lib/undo-done";
import type { SerializedTicket } from "@/lib/serialize";

type ColumnMeta = { id: string; name: string; isDone: boolean; subStates: string[] };
type LabelLite = { id: string; name: string; color: string };
type AgentLite = { id: string; name: string; color: string; kind: string; ownerUserId: string | null; ownerName: string | null };
type MemberLite = { id: string; name: string; avatarUrl?: string | null; avatarColor?: string | null };

/** The board ticket modal, opened via ?ticket=… on Today or Plan and closed back to that page. */
export function TodayTicketModal({
  ticket,
  columns,
  labels,
  agents,
  members,
  currentUser,
  returnTo = "/today",
}: {
  ticket: SerializedTicket;
  columns: ColumnMeta[];
  labels: LabelLite[];
  agents: AgentLite[];
  members: MemberLite[];
  currentUser: { id: string; name: string };
  returnTo?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [current, setCurrent] = React.useState(ticket);

  function close() {
    router.replace(returnTo, { scroll: false });
    router.refresh();
  }

  async function undo(before: SerializedTicket) {
    try {
      await undoDone(before);
      toast({ title: "Restored", variant: "success" });
      router.refresh();
    } catch (e) {
      toast({ title: "Couldn't undo", description: e instanceof Error ? e.message : undefined, variant: "error" });
    }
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
        toast({
          title: "Done",
          description: current.title,
          variant: "success",
          actionLabel: "Undo",
          duration: 7000,
          onAction: () => undo(before),
        });
        router.refresh();
      }}
    />
  );
}
