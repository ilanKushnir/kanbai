import { after, before, test } from "node:test";
import assert from "node:assert/strict";

import { db } from "@/lib/db";
import { HttpError } from "@/lib/api";
import { createBoard, createBoardColumn, deleteBoardColumn, reorderBoardColumns, updateBoardColumn } from "./boards";
import { createTicket, updateTicket } from "./tickets";
import { createNote, promoteNote } from "./notes";
import { acceptPendingInvitesFor, createWorkspaceInvite } from "./invites";
import { removeMember } from "./workspaces";

const actor = { type: "user" as const, id: "", name: "Owner" };
let wsId: string;
let boardId: string;
let columns: { id: string; name: string; isDone: boolean }[];
const status = (code: number) => (e: unknown) => e instanceof HttpError && e.status === code;

async function wipe() {
  await db.activityLog.deleteMany();
  await db.snapshot.deleteMany();
  await db.workspace.deleteMany();
  await db.user.deleteMany();
}

before(async () => {
  await wipe();
  const owner = await db.user.create({ data: { email: "o@tickets.test", name: "Owner" } });
  actor.id = owner.id;
  wsId = (await db.workspace.create({ data: { name: "W", slug: "w-tickets", ownerId: owner.id, members: { create: { userId: owner.id, role: "owner" } } } })).id;
  boardId = (await createBoard(wsId, { name: "Home" }, actor)).id;
  columns = await db.column.findMany({ where: { boardId }, orderBy: { position: "asc" } });
});
after(async () => {
  await wipe();
  await db.$disconnect();
});

const col = (done: boolean) => columns.find((c) => c.isDone === done)!;
const add = (title: string, columnId = col(false).id) => createTicket({ boardId, columnId, title }, actor);

test("an assignee id alone is enough to assign, and null alone to unassign", async () => {
  const t = await add("Assign me");
  assert.equal((await updateTicket(t.id, { assigneeUserId: null }, actor)).assignee, null);
  assert.equal((await updateTicket(t.id, { assigneeUserId: actor.id }, actor)).assignee?.id, actor.id);
});

test("an update with a bad assignee or label changes nothing, not even the column", async () => {
  const t = await add("All or nothing");
  await assert.rejects(() => updateTicket(t.id, { columnId: col(true).id, assigneeUserId: "nobody" }, actor), status(422));
  assert.equal((await db.ticket.findUniqueOrThrow({ where: { id: t.id } })).columnId, col(false).id);
});

test("board names can repeat after one was deleted", async () => {
  const slugs = [];
  for (let i = 0; i < 3; i++) slugs.push(await createBoard(wsId, { name: "Trips" }, actor));
  await db.board.delete({ where: { id: slugs[1].id } });
  const names = [await createBoard(wsId, { name: "Trips" }, actor), await createBoard(wsId, { name: "Trips" }, actor)].map((b) => b.slug);
  assert.deepEqual(names, ["trips-2", "trips-4"]);
});

test("cards become done, or open again, along with their column", async () => {
  const column = await createBoardColumn(wsId, boardId, { name: "Shipped" }, actor);
  const t = await add("Follows the column", column.id);
  const completedAt = async () => (await db.ticket.findUniqueOrThrow({ where: { id: t.id } })).completedAt;
  await updateBoardColumn(wsId, boardId, column.id, { isDone: true }, actor);
  assert.ok(await completedAt());
  await updateBoardColumn(wsId, boardId, column.id, { isDone: false }, actor);
  assert.equal(await completedAt(), null);
  await assert.rejects(() => deleteBoardColumn(wsId, boardId, column.id, actor), status(422)); // not empty
  await assert.rejects(() => reorderBoardColumns(wsId, boardId, [column.id], actor), status(422)); // not all of them
});

test("a task becomes one ticket, however many times it's asked for", async () => {
  const note = await createNote(actor.id, "Paint the fence");
  const input = { boardId, columnId: col(false).id, title: "Paint the fence" };
  const both = await Promise.allSettled([promoteNote(note.id, input, actor), promoteNote(note.id, input, actor)]);
  assert.ok(both.some((r) => r.status === "fulfilled"));
  assert.equal(await db.ticket.count({ where: { title: "Paint the fence" } }), 1);
});

test("removing someone also cancels the invite that would let them back in", async () => {
  const guest = await db.user.create({ data: { email: "guest@tickets.test", name: "Guest" } });
  await createWorkspaceInvite({ workspaceId: wsId, invitedById: actor.id, actorRole: "owner", email: guest.email });
  await db.workspaceMember.create({ data: { workspaceId: wsId, userId: guest.id, role: "member" } });
  await removeMember(wsId, guest.id);
  await acceptPendingInvitesFor(guest);
  assert.equal(await db.workspaceMember.count({ where: { userId: guest.id } }), 0);
});

test("moving a task to a board can be finished after it stopped half way", async () => {
  const note = await createNote(actor.id, "Half moved");
  const ticket = await createTicket({ boardId, title: "Half moved", sourceNoteId: note.id }, actor);
  const done = await promoteNote(note.id, { boardId, title: "Half moved" }, actor);
  assert.equal(done.id, ticket.id);
  assert.equal((await db.note.findUniqueOrThrow({ where: { id: note.id } })).status, "sorted");
  await assert.rejects(promoteNote(note.id, { boardId, title: "Half moved" }, actor), status(409));
});
