"use client";

import * as React from "react";
import { Users, ShieldCheck, UserPlus } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client-api";

type BoardMemberRow = {
  userId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  avatarColor: string | null;
  role: "owner" | "admin" | "member";
  implicit: boolean;
  level: "view" | "edit" | null;
};
type AccessLevel = "none" | "view" | "edit";

/**
 * Board-level sharing: who can see this board, at what level, and sharing by
 * email with an existing KanbAi account — they join the workspace and see the
 * board right away. Board sharing never creates accounts.
 */
export function BoardMembers({ boardId, boardName }: { boardId: string; boardName: string }) {
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [members, setMembers] = React.useState<BoardMemberRow[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [canManage, setCanManage] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteLevel, setInviteLevel] = React.useState<"view" | "edit">("edit");
  const [inviteBusy, setInviteBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    setFailed(false);
    try {
      const res = await api<{ members: BoardMemberRow[]; canManage: boolean }>(`/api/boards/${boardId}/members`);
      setMembers(res.members);
      setCanManage(res.canManage);
    } catch {
      setFailed(true);
    }
  }, [boardId]);

  function openModal() {
    setOpen(true);
    void load();
  }

  async function setLevel(userId: string, v: AccessLevel) {
    setBusyId(userId);
    try {
      const { members: next } = await api<{ members: BoardMemberRow[] }>(
        `/api/boards/${boardId}/members/${userId}`,
        { method: "PATCH", body: { level: v === "none" ? null : v } },
      );
      setMembers(next);
    } catch (e) {
      toast({ title: "Couldn't update access", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setBusyId(null);
    }
  }

  async function share() {
    if (!inviteEmail.trim()) return;
    setInviteBusy(true);
    try {
      const res = await api<{ shared: { name: string; implicit: boolean }; members: BoardMemberRow[] }>(
        `/api/boards/${boardId}/members`,
        { body: { email: inviteEmail.trim(), level: inviteLevel } },
      );
      setMembers(res.members);
      setInviteEmail("");
      toast({
        title: res.shared.implicit ? `${res.shared.name} already sees every board` : `Shared with ${res.shared.name}`,
        description: res.shared.implicit ? undefined : "It's on their Boards page now.",
        variant: "success",
      });
    } catch (e) {
      toast({ title: "Couldn't share", description: e instanceof Error ? e.message : undefined, variant: "error" });
    } finally {
      setInviteBusy(false);
    }
  }

  const withAccess = members?.filter((m) => m.implicit || m.level !== null).length ?? 0;

  return (
    <>
      <button
        onClick={openModal}
        title="Board members"
        aria-label="Board members"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg cursor-pointer max-md:h-10"
      >
        <Users className="h-4 w-4" />
        <span className="max-sm:hidden">Members</span>
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Board members" description={boardName} size="md">
        {members === null && failed ? (
          <div role="alert" className="flex flex-col items-center gap-3 py-6 text-sm text-fg-muted">
            Couldn&apos;t load the members.
            <Button size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : members === null ? (
          <div className="space-y-2 py-2">
            {[0, 1].map((i) => (
              <div key={i} className="h-12 rounded-xl bg-surface-2 animate-pulse-soft" />
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-fg-subtle">
              {withAccess} {withAccess === 1 ? "person has" : "people have"} access. Owners and admins see every
              board. Members see it once you give them access here.
            </p>

            <div className="space-y-2">
              {members.map((m) => (
                <div key={m.userId} className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5">
                  <Avatar name={m.name} src={m.avatarUrl} color={m.avatarColor ?? undefined} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span dir="auto" className="truncate text-sm font-medium">{m.name}</span>
                      <Badge tone={m.role === "owner" ? "iris" : m.role === "admin" ? "violet" : "slate"}>
                        {m.role}
                      </Badge>
                    </div>
                    {m.email && <div className="truncate text-xs text-fg-subtle">{m.email}</div>}
                  </div>
                  {m.implicit ? (
                    <span className="inline-flex items-center gap-1 text-xs text-fg-subtle">
                      <ShieldCheck className="h-3.5 w-3.5" /> all boards
                    </span>
                  ) : canManage ? (
                    <Segmented<AccessLevel>
                      label={`Access for ${m.name}`}
                      options={["none", "view", "edit"]}
                      value={m.level ?? "none"}
                      disabled={busyId === m.userId}
                      onChange={(v) => setLevel(m.userId, v)}
                    />
                  ) : (
                    <span className="text-xs capitalize text-fg-subtle">{m.level ?? "no access"}</span>
                  )}
                </div>
              ))}
            </div>

            {canManage && (
              <div className="rounded-xl border border-dashed border-border p-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-fg-muted">
                  <UserPlus className="h-3.5 w-3.5" /> Share with someone
                </div>
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void share();
                  }}
                >
                  <Input
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    aria-label="Their KanbAi email"
                    placeholder="Their KanbAi email"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <Segmented label="What they may do" options={["view", "edit"] as const} value={inviteLevel} onChange={setInviteLevel} />
                    <Button type="submit" variant="secondary" size="sm" disabled={inviteBusy || !inviteEmail.trim()}>
                      {inviteBusy ? "Sharing…" : "Share"}
                    </Button>
                  </div>
                  <p className="text-xs text-fg-subtle">
                    For an existing KanbAi account. They see this board right away.
                  </p>
                </form>
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
