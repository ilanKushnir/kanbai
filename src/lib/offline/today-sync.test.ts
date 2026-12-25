import { test } from "node:test";
import assert from "node:assert/strict";
import type { TodayNote, TodayTicket } from "@/lib/today-model";
import { opTitle, type TodayData, type TodayOp } from "./today-sync";

const data = {
  notes: [{ id: "n1", body: "קניות לשבת\nחלב, ביצים" } as TodayNote],
  tickets: [{ id: "t1", title: "Fix login" } as TodayTicket],
} as TodayData;
const title = (op: object) => opTitle(data, op as TodayOp);

test("a refused edit is named by its task's first line or its ticket's title", () => {
  assert.equal(title({ kind: "note.patch", id: "n1" }), "קניות לשבת");
  assert.equal(title({ kind: "ticket.move", id: "t1" }), "Fix login");
  assert.equal(title({ kind: "note.create", note: { id: "n2", body: "New" } }), "New");
  assert.equal(title({ kind: "note.patch", id: "gone" }), null);
  assert.equal(title({ kind: "dayplan.set", day: "2026-01-01" }), null);
});
