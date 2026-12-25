"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, LogOut, Check } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { SettingsTabs } from "./settings-tabs";
import { api } from "@/lib/client-api";
import { clearDevice } from "@/lib/offline/clear-device";
import { getSnapshot } from "@/lib/offline/sync-store";
import { AVATAR_COLORS, DEFAULT_AVATAR_COLOR } from "@/lib/avatar-colors";
import { cn } from "@/lib/utils";

type Props = {
  isManager: boolean;
  user: {
    name: string;
    email: string;
    avatarUrl: string | null;
    avatarColor: string | null;
    createdAt: string;
    isSystemAdmin: boolean;
    role: string;
    workspaceName: string;
  };
};

export function AccountView({ isManager, user }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const confirm = useConfirm();

  const [name, setName] = React.useState(user.name);
  const [email, setEmail] = React.useState(user.email);
  const [avatarUrl, setAvatarUrl] = React.useState(user.avatarUrl ?? "");
  const [avatarColor, setAvatarColor] = React.useState(user.avatarColor ?? DEFAULT_AVATAR_COLOR);
  const [savingProfile, setSavingProfile] = React.useState(false);

  const [curPw, setCurPw] = React.useState("");
  const [newPw, setNewPw] = React.useState("");
  const [confirmPw, setConfirmPw] = React.useState("");
  const [savingPw, setSavingPw] = React.useState(false);

  const profileDirty =
    name !== user.name ||
    email !== user.email ||
    avatarUrl !== (user.avatarUrl ?? "") ||
    avatarColor !== (user.avatarColor ?? DEFAULT_AVATAR_COLOR);

  async function saveProfile() {
    if (!name.trim()) return toast({ title: "Name can't be empty", variant: "error" });
    setSavingProfile(true);
    try {
      await api("/api/account", {
        method: "PATCH",
        // The brand default is stored as null so future default changes apply.
        body: { name: name.trim(), email, avatarUrl, avatarColor: avatarColor === DEFAULT_AVATAR_COLOR ? null : avatarColor },
      });
      toast({ title: "Profile updated", variant: "success" });
      router.refresh();
    } catch (e) {
      toast({ title: "Couldn't save", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setSavingProfile(false);
    }
  }

  async function changePassword() {
    if (newPw.length < 8) return toast({ title: "New password must be at least 8 characters", variant: "error" });
    if (newPw !== confirmPw) return toast({ title: "Passwords don't match", variant: "error" });
    setSavingPw(true);
    try {
      await api("/api/account/password", { body: { currentPassword: curPw, newPassword: newPw } });
      toast({ title: "Password changed", variant: "success" });
      setCurPw("");
      setNewPw("");
      setConfirmPw("");
    } catch (e) {
      toast({ title: "Couldn't change password", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setSavingPw(false);
    }
  }

  async function signOutEverywhere() {
    const yes = await confirm({
      title: "Sign out everywhere?",
      body: `Every device is signed out, including this one. Agents keep working.${getSnapshot().status.pending > 0 ? " Changes on this device that haven't synced yet will be lost." : ""}`,
      action: "Sign out everywhere",
    });
    if (!yes) return;
    try {
      await api("/api/account/sessions", { method: "DELETE" });
      await clearDevice();
      router.push("/login");
      router.refresh();
    } catch (e) {
      toast({ title: "Couldn't sign out", description: e instanceof Error ? e.message : undefined, variant: "error" });
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-6 md:py-8">
      <h1 className="font-display mb-1 text-[2rem] font-medium leading-tight">Settings</h1>
      <p className="mb-5 text-sm text-fg-muted">Manage your profile and account security.</p>
      <SettingsTabs isManager={isManager} />

      {/* Profile */}
      <section className="mb-6">
        <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-fg-subtle">Profile</h2>
        <div className="space-y-4 rounded-xl border border-border bg-surface p-4 shadow-card">
          <div className="flex items-center gap-3">
            <Avatar name={name || user.name} src={avatarUrl || null} color={avatarColor} size={56} />
            <div className="text-sm text-fg-muted">
              <div className="font-medium text-fg">{user.workspaceName}</div>
              <div><span className="capitalize">{user.role}</span> · member since {new Date(user.createdAt).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</div>
            </div>
            {user.isSystemAdmin && (
              <Badge tone="iris" className="ml-auto shrink-0 whitespace-nowrap">
                <ShieldCheck className="h-3 w-3" /> System admin
              </Badge>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="acc-name">Display name</Label>
              <Input id="acc-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
            </div>
            <div>
              <Label htmlFor="acc-email">Email</Label>
              <Input id="acc-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <div>
            <Label htmlFor="acc-avatar">Avatar image URL</Label>
            <Input
              id="acc-avatar"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://…/photo.jpg"
            />
          </div>
          <fieldset>
            <legend className="block text-xs font-medium text-fg-muted mb-1.5">Avatar color</legend>
            <div className="mt-1 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Avatar color">
              {AVATAR_COLORS.map((c) => {
                const selected = avatarColor === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    title={c.label}
                    aria-label={c.label}
                    onClick={() => setAvatarColor(c.value)}
                    className={cn(
                      "grid h-8 w-8 place-items-center rounded-full transition-transform cursor-pointer hover:scale-110",
                      selected && "ring-2 ring-ring ring-offset-2 ring-offset-surface",
                    )}
                    style={{ background: `linear-gradient(135deg, ${c.value}, color-mix(in oklab, ${c.value} 78%, #000))` }}
                  >
                    {selected && <Check className="h-4 w-4 text-white" />}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-fg-subtle">
              Shown behind your initials wherever you have no avatar image.
            </p>
          </fieldset>
          <div className="flex justify-end">
            <Button variant="primary" onClick={saveProfile} disabled={!profileDirty || savingProfile}>
              {savingProfile ? "Saving…" : "Save profile"}
            </Button>
          </div>
        </div>
      </section>

      {/* Password */}
      <section className="mb-6">
        <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-fg-subtle">Password</h2>
        <div className="space-y-4 rounded-xl border border-border bg-surface p-4 shadow-card">
          <div>
            <Label htmlFor="cur-pw">Current password</Label>
            <Input id="cur-pw" type="password" value={curPw} onChange={(e) => setCurPw(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="new-pw">New password</Label>
              <Input id="new-pw" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
            </div>
            <div>
              <Label htmlFor="confirm-pw">Confirm new password</Label>
              <Input id="confirm-pw" type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" />
            </div>
          </div>
          <div className="flex justify-end">
            <Button variant="primary" onClick={changePassword} disabled={!curPw || !newPw || savingPw}>
              {savingPw ? "Updating…" : "Change password"}
            </Button>
          </div>
        </div>
      </section>

      {/* Security */}
      <section>
        <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-fg-subtle">Security</h2>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface p-4 shadow-card">
          <div className="text-sm">
            <div className="font-medium">Sign out everywhere</div>
            <div className="text-fg-muted">Revoke every active session on all devices.</div>
          </div>
          <Button variant="danger" onClick={signOutEverywhere}>
            <LogOut className="h-4 w-4" /> Sign out all
          </Button>
        </div>
      </section>
    </div>
  );
}
