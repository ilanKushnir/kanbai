import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { db } from "@/lib/db";
import { hashApiKey } from "@/lib/crypto";
import { listActivity } from "@/lib/services/activity-feed";
import { createNote, deleteNote } from "@/lib/services/notes";
import { GET as LIST_NOTES } from "./notes/route";
import { GET as LIST_TRASH, POST as RESTORE } from "./trash/route";
import { POST as ADD_MEMBER } from "./members/route";
import { GET as GET_TICKET, PATCH as PATCH_TICKET } from "./tickets/[ticketId]/route";
import { POST as COMMENT } from "./tickets/[ticketId]/comments/route";
import { POST as ADD_COLUMN } from "./boards/[boardId]/columns/route";

// What an agent's key may reach is what its owner may reach, on every route.

const OWNER_KEY = "kbai_live_reach_owner_00000000000000";
const GUEST_KEY = "kbai_live_reach_guest_00000000000000";
const WIDE_KEY = "kbai_live_reach_wide_000000000000000";

let ws: string, boss: string, guest: string, shown: string, hidden: string, shownTicket: string, hiddenTicket: string;

const req = (key: string, method = "GET", body?: unknown) =>
  new Request("http://test.local/api/v1", {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const ticketCtx = (ticketId: string) => ({ params: Promise.resolve({ ticketId }) });

async function wipe() {
  await db.activityLog.deleteMany();
  await db.workspace.deleteMany();
  await db.note.deleteMany();
  await db.user.deleteMany();
}

before(async () => {
  await wipe();
  boss = (await db.user.create({ data: { email: "boss@reach.test", name: "Boss" } })).id;
  guest = (await db.user.create({ data: { email: "guest@reach.test", name: "Guest" } })).id;
  ws = (
    await db.workspace.create({
      data: { name: "Reach", slug: "reach", ownerId: boss, members: { create: [{ userId: boss, role: "owner" }, { userId: guest, role: "member" }] } },
    })
  ).id;
  const mk = async (name: string) => {
    const b = await db.board.create({ data: { workspaceId: ws, name, slug: name.toLowerCase(), columns: { create: { name: "Backlog" } } }, include: { columns: true } });
    const t = await db.ticket.create({ data: { boardId: b.id, columnId: b.columns[0].id, title: `${name} ticket` } });
    return [b.id, t.id];
  };
  [shown, shownTicket] = await mk("Shown");
  [hidden, hiddenTicket] = await mk("Hidden");
  await db.boardAccess.create({ data: { boardId: shown, userId: guest, level: "view" } });
  const scopes = "boards:read,boards:write,tickets:read,tickets:write,comments:write,notes:read,notes:write,members:read,members:write";
  await db.agent.createMany({
    data: [
      { workspaceId: ws, name: "Boss's", ownerUserId: boss, apiKeyHash: hashApiKey(OWNER_KEY), scopes },
      { workspaceId: ws, name: "Guest's", ownerUserId: guest, apiKeyHash: hashApiKey(GUEST_KEY), scopes },
      { workspaceId: ws, name: "Wide", apiKeyHash: hashApiKey(WIDE_KEY), scopes },
    ],
  });
});

after(async () => {
  await wipe();
  await db.$disconnect();
});

test("notes: an owned agent sees its owner's only, even when the owner runs the workspace", async () => {
  await createNote(boss, "Boss note");
  await createNote(guest, "Guest note");
  const bodies = async (key: string) => (await (await LIST_NOTES(req(key))).json()).notes.map((n: { body: string }) => n.body).sort();
  assert.deepEqual(await bodies(OWNER_KEY), ["Boss note"]);
  assert.deepEqual(await bodies(GUEST_KEY), ["Guest note"]);
  assert.deepEqual(await bodies(WIDE_KEY), ["Boss note", "Guest note"]);
});

test("view-only access: read and comment, no edits, no columns", async () => {
  assert.equal((await GET_TICKET(req(GUEST_KEY), ticketCtx(shownTicket))).status, 200);
  assert.equal((await COMMENT(req(GUEST_KEY, "POST", { body: "Hi" }), ticketCtx(shownTicket))).status, 201);
  const edit = await PATCH_TICKET(req(GUEST_KEY, "PATCH", { title: "Nope" }), ticketCtx(shownTicket));
  assert.equal(edit.status, 403);
  assert.equal((await edit.json()).error.code, "view_only");
  assert.equal((await ADD_COLUMN(req(GUEST_KEY, "POST", { name: "X" }), { params: Promise.resolve({ boardId: shown }) })).status, 403);
  assert.equal((await PATCH_TICKET(req(GUEST_KEY, "PATCH", { title: "Nope" }), ticketCtx(hiddenTicket))).status, 404);
  assert.equal((await ADD_COLUMN(req(OWNER_KEY, "POST", { name: "X" }), { params: Promise.resolve({ boardId: hidden }) })).status, 201);
});

test("trash: listed and restored within the same reach; deleted tickets are gone elsewhere", async () => {
  await db.ticket.updateMany({ data: { deletedAt: new Date() } });
  const note = await createNote(boss, "Private thing");
  await deleteNote(note.id);
  const trash = async (key: string) => (await LIST_TRASH(req(key))).json();
  assert.deepEqual((await trash(GUEST_KEY)).tickets.map((t: { title: string }) => t.title), ["Shown ticket"]);
  assert.deepEqual((await trash(GUEST_KEY)).notes, []);
  assert.equal((await trash(OWNER_KEY)).tickets.length, 2);

  const restore = (key: string, type: string, id: string) => RESTORE(req(key, "POST", { action: "restore", type, id }));
  assert.equal((await restore(GUEST_KEY, "note", note.id)).status, 404);
  assert.equal((await restore(GUEST_KEY, "ticket", hiddenTicket)).status, 404);
  assert.equal((await restore(GUEST_KEY, "ticket", shownTicket)).status, 403); // view-only
  assert.equal((await GET_TICKET(req(OWNER_KEY), ticketCtx(shownTicket))).status, 404);
  assert.equal((await restore(OWNER_KEY, "ticket", shownTicket)).status, 200);
  assert.equal((await restore(OWNER_KEY, "ticket", shownTicket)).status, 422); // no longer in the trash
  assert.equal((await GET_TICKET(req(OWNER_KEY), ticketCtx(shownTicket))).status, 200);
});

test("adding someone who is already a member never changes the owner or demotes anyone", async () => {
  const role = async (userId: string) => (await db.workspaceMember.findFirstOrThrow({ where: { workspaceId: ws, userId } })).role;
  await db.workspaceMember.updateMany({ where: { userId: guest }, data: { role: "admin" } });
  await ADD_MEMBER(req(WIDE_KEY, "POST", { email: "boss@reach.test", role: "member" }));
  await ADD_MEMBER(req(WIDE_KEY, "POST", { email: "guest@reach.test", role: "member" }));
  assert.deepEqual([await role(boss), await role(guest)], ["owner", "admin"]);
  await db.workspaceMember.updateMany({ where: { userId: guest }, data: { role: "member" } });
  await ADD_MEMBER(req(WIDE_KEY, "POST", { email: "guest@reach.test", role: "admin" }));
  assert.equal(await role(guest), "admin");
  await db.workspaceMember.updateMany({ where: { userId: guest }, data: { role: "member" } });
});

test("the feed hides note rows whose owner is unknown, and other workspaces' member rows", async () => {
  const other = await db.user.create({ data: { email: "other@reach.test", name: "Other" } });
  const away = await db.workspace.create({ data: { name: "Away", slug: "away", ownerId: other.id, members: { create: { userId: other.id, role: "owner" } } } });
  const secret = await createNote(other.id, "Other's secret");
  await deleteNote(secret.id);
  await db.note.delete({ where: { id: secret.id } }); // purged: only the log's meta is left
  await db.activityLog.createMany({
    data: [
      { actorType: "user", actorName: "?", action: "note.updated", meta: JSON.stringify({ noteId: "gone", excerpt: "Old secret" }) },
      { actorType: "agent", actorName: "?", action: "member.removed", meta: JSON.stringify({ workspaceId: away.id, userId: guest }) },
    ],
  });
  const here = await listActivity({ workspaceId: ws, limit: 200 });
  assert.ok(!here.some((a) => a.note?.body.includes("secret") || a.action === "member.removed"));
  const mine = await listActivity({ workspaceId: ws, limit: 200, noteUserId: guest });
  assert.ok(!mine.some((a) => a.note?.body.includes("Boss")));
  assert.equal((await listActivity({ workspaceId: away.id })).filter((a) => a.action === "note.deleted").length, 1);
});

test("a disabled or departed owner switches the agent off", async () => {
  await db.user.update({ where: { id: guest }, data: { status: "disabled" } });
  assert.equal((await LIST_NOTES(req(GUEST_KEY))).status, 403);
  await db.user.update({ where: { id: guest }, data: { status: "active" } });
  assert.equal((await LIST_NOTES(req(GUEST_KEY))).status, 200);
  await db.workspaceMember.deleteMany({ where: { userId: guest } });
  assert.equal((await LIST_NOTES(req(GUEST_KEY))).status, 403);
});
