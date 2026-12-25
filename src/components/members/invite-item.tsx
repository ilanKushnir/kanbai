"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Link2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { useCopy } from "@/components/ui/use-copy";
import { api } from "@/lib/client-api";

export const inviteUrl = (token: string) => `${window.location.origin}/invite/${token}`;

/** A pending invite: copy its link, or revoke it. */
export function InviteItem({
  invite,
  meta,
  path,
}: {
  invite: { token: string; email: string | null };
  /** What it invites to. */
  meta: string;
  /** The endpoint that deletes it. */
  path: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { copied, copy } = useCopy();
  const [busy, setBusy] = React.useState(false);

  async function revoke() {
    const yes = await confirm({
      title: invite.email ? `Revoke the invite for ${invite.email}?` : "Revoke this invite?",
      body: "Its link stops working right away.",
      action: "Revoke invite",
    });
    if (!yes) return;
    setBusy(true);
    try {
      await api(path, { method: "DELETE" });
      toast({ title: "Invite revoked" });
      router.refresh();
    } catch (e) {
      toast({ title: "Couldn't revoke the invite", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3 rounded-xl border border-dashed border-border px-3.5 py-2.5">
      <Link2 className="h-4 w-4 shrink-0 text-fg-subtle" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{invite.email || "Anyone with the link"}</div>
        <div suppressHydrationWarning className="text-xs text-fg-subtle">{meta}</div>
      </div>
      <Button size="sm" variant="outline" onClick={() => void copy(inviteUrl(invite.token))}>
        {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? "Copied" : "Copy link"}
      </Button>
      <button
        type="button"
        onClick={() => void revoke()}
        disabled={busy}
        className="grid h-9 w-9 place-items-center rounded-lg text-fg-subtle hover:bg-danger-soft hover:text-danger disabled:opacity-50 cursor-pointer"
        aria-label="Revoke invite"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}
