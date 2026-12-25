"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, LogOut, Settings, CircleUser, ShieldCheck, ChevronsUpDown, Building2 } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Menu, MenuItem } from "@/components/ui/menu";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { ThemeToggle } from "@/components/theme-toggle";
import { api } from "@/lib/client-api";
import { clearOfflineData, getSnapshot } from "@/lib/offline/sync-store";
import { cn } from "@/lib/utils";

export type WorkspaceOption = { id: string; name: string; role: string; active: boolean };

const LINK = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-sm hover:bg-surface-2 max-md:py-2.5";

export function UserMenu({
  userName,
  userEmail,
  userAvatarUrl,
  userAvatarColor,
  isSystemAdmin,
  workspaces,
  compact = false,
}: {
  userName: string;
  userEmail: string;
  userAvatarUrl?: string | null;
  userAvatarColor?: string | null;
  isSystemAdmin: boolean;
  workspaces: WorkspaceOption[];
  compact?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = React.useState(false);
  const active = workspaces.find((w) => w.active);

  async function switchTo(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await api("/api/workspaces/switch", { body: { workspaceId: id } });
      window.location.assign("/today");
    } catch (e) {
      toast({ title: "Couldn't switch workspace", description: e instanceof Error ? e.message : undefined, variant: "error" });
      setBusy(false);
    }
  }

  async function logout() {
    const { pending } = getSnapshot().status;
    if (
      pending > 0 &&
      !(await confirm({
        title: pending === 1 ? "1 change hasn't synced yet" : `${pending} changes haven't synced yet`,
        body: "Logging out clears this device, and they will be lost. Go online first to keep them.",
        action: "Log out anyway",
      }))
    )
      return;
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    // Nothing of this account stays on the device: saved Today data and the
    // offline page cache (it holds rendered pages). `caches` is missing on
    // plain http.
    clearOfflineData();
    try {
      const keys = (await window.caches?.keys()) ?? [];
      await Promise.all(keys.filter((k) => k.startsWith("kanbai-")).map((k) => caches.delete(k)));
    } catch {}
    router.push("/login");
    router.refresh();
  }

  return (
    <Menu
      kind="dialog"
      label="Account"
      align={compact ? "end" : "start"}
      contentClassName="w-64 p-1.5"
      trigger={
        <button
          type="button"
          aria-label={`Account: ${userName}`}
          className={cn(
            "flex w-full items-center gap-2 rounded-lg p-1.5 text-start transition-colors hover:bg-surface-2 cursor-pointer",
            compact && "h-9 w-9 justify-center p-0",
          )}
        >
          <Avatar name={userName} src={userAvatarUrl} color={userAvatarColor ?? undefined} size={compact ? 30 : 28} />
          {!compact && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{userName}</span>
                <span className="block truncate text-xs text-fg-subtle">{active?.name ?? userEmail}</span>
              </span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 text-fg-subtle" />
            </>
          )}
        </button>
      }
    >
      {(close) => (
        <>
          <div className="px-2.5 py-2">
            <div className="truncate text-sm font-semibold">{userName}</div>
            <div className="truncate text-xs text-fg-subtle">{userEmail}</div>
            {isSystemAdmin && (
              <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-primary-soft px-1.5 py-0.5 text-[0.625rem] font-semibold text-primary-soft-fg">
                <ShieldCheck className="h-3 w-3" /> System admin
              </span>
            )}
          </div>

          {workspaces.length > 1 && (
            <>
              <div className="my-1 h-px bg-border" />
              <div className="px-2.5 pb-1 pt-1 text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">
                Workspaces
              </div>
              {workspaces.map((w) => (
                <MenuItem key={w.id} active={w.active} disabled={busy} onClick={() => (w.active ? close() : void switchTo(w.id))}>
                  <Building2 className="h-4 w-4 shrink-0 text-fg-subtle" />
                  <span dir="auto" className="min-w-0 flex-1 truncate">{w.name}</span>
                  {w.active && <Check className="h-4 w-4 shrink-0" />}
                </MenuItem>
              ))}
            </>
          )}

          <div className="my-1 h-px bg-border" />
          <Link href="/settings/account" onClick={close} className={LINK}>
            <CircleUser className="h-4 w-4 text-fg-subtle" /> Account
          </Link>
          <Link href="/settings" onClick={close} className={LINK}>
            <Settings className="h-4 w-4 text-fg-subtle" /> Settings
          </Link>
          {isSystemAdmin && (
            <Link href="/admin" onClick={close} className={LINK}>
              <ShieldCheck className="h-4 w-4 text-fg-subtle" /> Global admin
            </Link>
          )}
          <div className="flex items-center justify-between rounded-lg py-1 ps-2.5 text-sm">
            <span className="text-fg-muted">Theme</span>
            <ThemeToggle />
          </div>

          <div className="my-1 h-px bg-border" />
          <MenuItem
            className="text-danger hover:bg-danger-soft"
            onClick={() => {
              close();
              void logout();
            }}
          >
            <LogOut className="h-4 w-4" /> Log out
          </MenuItem>
        </>
      )}
    </Menu>
  );
}
