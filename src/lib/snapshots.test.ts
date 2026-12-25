import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { db } from "@/lib/db";
import { createSnapshot, restoreSnapshot } from "./snapshots";
import { createBoard, setBoardPublic } from "./services/boards";
import { addComment, createTicket, deleteTicket, transferTicket, updateTicket } from "./services/tickets";
import { createSubtask } from "./services/subtasks";
import { createNote, promoteNote } from "./services/notes";

// Restoring puts boards back, and must not cost anything the user still has:
// the trash, a board's privacy, or a task that was filed as a ticket.

let ws: string, userId: string;
const me = () => ({ type: "user" as const, id: userId, name: "Ilan" });

async function wipe() {
  await db.activityLog.deleteMany();
  await db.workspace.deleteMany();
  await db.note.deleteMany();
  await db.user.deleteMany();
}

before(async () => {
  await wipe();
  userId = (await db.user.create({ data: { email: "ilan@snap.test", name: "Ilan" } })).id;
  ws = (await db.workspace.create({ data: { name: "Snap", slug: "snap", ownerId: userId, members: { create: { userId, role: "owner" } } } })).id;
});

after(async () => {
  await wipe();
  await db.$disconnect();
});

const live = async (boardId: string) =>
  (await db.ticket.findMany({ where: { boardId, deletedAt: null }, orderBy: { number: "asc" } })).map((t) => t.title);

test("a restore round-trips the board and leaves the trash, sharing and tasks right", async () => {
  const home = await createBoard(ws, { name: "Home" }, me());
  const work = await createBoard(ws, { name: "Work" }, me());
  const kept = await createTicket({ boardId: home.id, title: "Paint", labelNames: ["Weekend"] }, me());
  await createSubtask(kept.id, "Buy paint", me());
  await addComment(kept.id, "Blue", me());
  const moved = await createTicket({ boardId: home.id, title: "Moves away" }, me());
  const oldTrash = await createTicket({ boardId: home.id, title: "Old trash" }, me());
  await deleteTicket(oldTrash.id, me());
  await setBoardPublic(home.id, true);

  const snap = await createSnapshot(ws, { reason: "test" });

  await setBoardPublic(home.id, false);
  await updateTicket(kept.id, { title: "Changed", labelNames: ["Other"] }, me());
  await transferTicket(moved.id, work.id, null, me());
  const task = await createNote(userId, "Filed later");
  const filed = await promoteNote(task.id, { boardId: home.id, title: "Filed later" }, me());
  const column = await db.column.create({ data: { boardId: home.id, name: "New column", position: 9 } });
  const newTrash = await createTicket({ boardId: home.id, columnId: column.id, title: "New trash" }, me());
  await deleteTicket(newTrash.id, me());
  await deleteTicket(kept.id, me());

  await restoreSnapshot(snap.id, ws);

  assert.deepEqual(await live(home.id), ["Paint", "Moves away"]);
  assert.deepEqual(await live(work.id), []);
  const back = await db.ticket.findUniqueOrThrow({
    where: { id: kept.id },
    include: { labels: { include: { label: true } }, subtasks: true, comments: true, assignees: true },
  });
  assert.deepEqual(
    [back.labels.map((l) => l.label.name), back.subtasks.map((s) => s.title), back.comments.map((c) => c.body), back.assignees.map((a) => a.userId)],
    [["Weekend"], ["Buy paint"], ["Blue"], [userId]],
  );
  const trash = await db.ticket.findMany({ where: { deletedAt: { not: null } }, include: { column: true }, orderBy: { title: "asc" } });
  assert.deepEqual(trash.map((t) => [t.title, t.column.name]), [["New trash", "Ideas"], ["Old trash", "Ideas"]]);
  assert.deepEqual(
    await db.board.findUniqueOrThrow({ where: { id: home.id }, select: { isPublic: true, publicId: true } }),
    { isPublic: false, publicId: null },
  );
  assert.equal(await db.ticket.count({ where: { id: filed.id } }), 0);
  assert.equal((await db.note.findUniqueOrThrow({ where: { id: task.id } })).status, "inbox");

  // Undo the restore: the pre-restore snapshot brings the later work back.
  const undo = await db.snapshot.findFirstOrThrow({ where: { workspaceId: ws, kind: "pre_restore" } });
  await restoreSnapshot(undo.id, ws);
  assert.deepEqual(await live(home.id), ["Filed later"]);
  assert.deepEqual(await live(work.id), ["Moves away"]);
  assert.equal((await db.note.findUniqueOrThrow({ where: { id: task.id } })).status, "sorted");
});

test("a board deleted since the snapshot comes back, private and with a free address", async () => {
  const board = await createBoard(ws, { name: "Trip" }, me());
  await setBoardPublic(board.id, true);
  await createTicket({ boardId: board.id, title: "Book hotel" }, me());
  const snap = await createSnapshot(ws, { reason: "test" });
  await db.board.delete({ where: { id: board.id } });
  await createBoard(ws, { name: "Trip" }, me());
  await restoreSnapshot(snap.id, ws);
  const back = await db.board.findUniqueOrThrow({ where: { id: board.id } });
  assert.equal(back.isPublic, false);
  assert.match(back.slug, /^trip-r/);
  assert.deepEqual(await live(board.id), ["Book hotel"]);
});

test("a snapshot from before columns had stages puts them back without one", async () => {
  const board = await createBoard(ws, { name: "Old" }, me());
  const snap = await createSnapshot(ws, { reason: "test" });
  const row = await db.snapshot.findUniqueOrThrow({ where: { id: snap.id } });
  const older = JSON.stringify(JSON.parse(row.payload), (k, v) => (k === "stage" || k === "subStates" ? undefined : v));
  await db.snapshot.update({ where: { id: snap.id }, data: { payload: older } });
  const column = await db.column.findFirstOrThrow({ where: { boardId: board.id } });
  await db.column.update({ where: { id: column.id }, data: { stage: "done", subStates: '["Waiting"]' } });
  await restoreSnapshot(snap.id, ws);
  const back = await db.column.findUniqueOrThrow({ where: { id: column.id } });
  assert.deepEqual([back.stage, back.subStates], [null, null]);
});
