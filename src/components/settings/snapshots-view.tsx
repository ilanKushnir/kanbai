"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Camera, History, RotateCcw, Trash2, Bot, Hand, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useConfirm } from "@/components/ui/confirm";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { useServerState } from "@/components/use-server-state";
import { SettingsTabs } from "./settings-tabs";
import { api } from "@/lib/client-api";
import { timeAgo } from "@/lib/utils";

type Snap = {
  id: string;
  kind: string;
  reason: string;
  agentName: string | null;
  boardCount: number;
  ticketCount: number;
  createdAt: string;
};

const KIND_META: Record<string, { label: string; tone: string; icon: React.ComponentType<{ className?: string }> }> = {
  auto: { label: "Before an agent", tone: "iris", icon: Bot },
  manual: { label: "Manual", tone: "slate", icon: Hand },
  pre_restore: { label: "Before a restore", tone: "amber", icon: Shield },
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function SnapshotsView({ snapshots: initial }: { snapshots: Snap[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [snapshots, setSnapshots] = useServerState(initial);
  const [busy, setBusy] = React.useState(false);

  async function takeSnapshot() {
    setBusy(true);
    try {
      await api("/api/snapshots", { method: "POST" });
      toast({ title: "Snapshot saved", variant: "success" });
      router.refresh();
    } catch (e) {
      toast({ title: "Couldn't save a snapshot", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function restore(snap: Snap) {
    const yes = await confirm({
      title: "Restore this snapshot?",
      body: `Your boards go back to how they were ${timeAgo(snap.createdAt)}: ${plural(snap.boardCount, "board")}, ${plural(snap.ticketCount, "ticket")}. Boards made since then stay. What you have now is saved as a snapshot first, so you can come back to it.`,
      action: "Restore boards",
      danger: false,
    });
    if (!yes) return;
    setBusy(true);
    try {
      await api(`/api/snapshots/${snap.id}/restore`, { method: "POST" });
      toast({ title: "Boards restored", description: "What you had before is saved as a snapshot.", variant: "success" });
      router.refresh();
    } catch (e) {
      toast({ title: "Couldn't restore", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function del(snap: Snap) {
    const yes = await confirm({ title: "Delete this snapshot?", body: "You won't be able to restore your boards to it.", action: "Delete snapshot" });
    if (!yes) return;
    try {
      await api(`/api/snapshots/${snap.id}`, { method: "DELETE" });
      setSnapshots((prev) => prev.filter((s) => s.id !== snap.id));
    } catch (e) {
      toast({ title: "Couldn't delete the snapshot", description: e instanceof Error ? e.message : undefined, variant: "error" });
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-6 md:py-8">
      <h1 className="font-display mb-1 text-[2rem] font-medium leading-tight">Settings</h1>
      <p className="mb-5 text-sm text-fg-muted">Restore your boards to an earlier state.</p>
      <SettingsTabs isManager={true} />

      <div className="mb-5 flex flex-col items-start justify-between gap-4 rounded-2xl sm:flex-row border border-border bg-surface p-4">
        <div className="flex gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
            <History className="h-4.5 w-4.5" />
          </span>
          <div className="text-sm text-fg-muted">
            KanbAi saves a copy of your boards before an agent starts working on them. Restore any of them below. What you
            have now is saved first, so you can always go back.
          </div>
        </div>
        <Button variant="secondary" onClick={takeSnapshot} disabled={busy} className="shrink-0">
          <Camera className="h-4 w-4" /> Snapshot now
        </Button>
      </div>

      {snapshots.length === 0 ? (
        <EmptyState
          icon={History}
          title="No snapshots yet"
          description="The next one is taken when an agent makes a change. You can also take one now."
        />
      ) : (
        <div className="space-y-2">
          {snapshots.map((s) => {
            const meta = KIND_META[s.kind] ?? KIND_META.manual;
            const Icon = meta.icon;
            return (
              <div
                key={s.id}
                className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-3 shadow-card"
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-fg-muted">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    <span dir="auto" className="truncate text-sm font-medium">
                      {s.reason || (s.agentName ? `Before ${s.agentName}` : "Snapshot")}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-fg-subtle" suppressHydrationWarning>
                    {timeAgo(s.createdAt)} · {plural(s.boardCount, "board")} · {plural(s.ticketCount, "ticket")}
                  </div>
                </div>
                <Button variant="secondary" size="sm" onClick={() => void restore(s)} disabled={busy}>
                  <RotateCcw className="h-3.5 w-3.5" /> Restore
                </Button>
                <button
                  onClick={() => del(s)}
                  aria-label="Delete snapshot"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-fg-subtle transition-colors hover:bg-danger-soft hover:text-danger cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
