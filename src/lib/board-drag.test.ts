import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// These guard the section-based drag/drop model on the board: empty columns AND
// empty sub-state bands must be drop targets, drops must persist consistently,
// and a cancelled/void drag must not strand an optimistic move.
const boardView = ["board-view.tsx", "board-model.ts", "board-column.tsx", "add-card.tsx"]
  .map((f) => readFileSync(`src/components/board/${f}`, "utf8"))
  .join("\n");
const tickets = readFileSync("src/lib/services/tickets.ts", "utf8");
const boardsSvc = readFileSync("src/lib/services/boards.ts", "utf8");

test("Board uses a pointer-first collision strategy so empty columns/bands are droppable", () => {
  // pointerWithin → rectIntersection, with a closestCenter fallback for dead space.
  assert.match(boardView, /pointerWithin\(args\)/);
  assert.match(boardView, /rectIntersection\(args\)/);
  assert.match(boardView, /getFirstCollision\(closestCenter\(args\), "id"\)/);
  // The old corner-based strategy (which strands empty columns) must be gone.
  assert.doesNotMatch(boardView, /closestCorners/);
});

test("Each sub-state is its own droppable band (section-keyed containers)", () => {
  assert.match(boardView, /function sectionKey\(/);
  assert.match(boardView, /function columnSectionKeys\(/);
  // Bands and the plain column body are both rendered as a droppable <Section>.
  assert.match(boardView, /useDroppable\(\{ id \}\)/);
});

test("A cancelled or void drag reverts the optimistic move (no stranded card)", () => {
  assert.match(boardView, /const shown = sortContainers\(containersRef\.current\);\s*setCont\(shown\);\s*dragSnapshot\.current = shown/);
  assert.match(boardView, /function onDragCancel\(\)/);
  assert.match(boardView, /onDragCancel=\{onDragCancel\}/);
  // onDragEnd restores the snapshot when released onto nothing.
  assert.match(boardView, /if \(!over\) \{\s*\n\s*\/\/[^\n]*\n\s*setCont\(dragSnapshot\.current\);/);
});

test("Dragging over a sub-stated column overlays equal-height drop zones for each band", () => {
  // Zone ids wrap section keys; both drag handlers must resolve them back.
  assert.match(boardView, /const ZONE_PREFIX = /);
  assert.match(boardView, /function zoneSection\(/);
  assert.match(boardView, /function SubStateZones\(/);
  // Zones fill the visible column equally (flex-1 targets on an absolute overlay).
  assert.match(boardView, /absolute inset-0 z-10 flex flex-col/);
  assert.match(boardView, /min-h-0 flex-1 flex-col items-center justify-center/);
  // When the pointer is inside a zone, the zone wins collision detection outright.
  assert.match(boardView, /if \(zone\) return \[\{ id: zone\.id \}\];/);
  // Zones mount mid-drag, so droppable rects are re-measured continuously.
  assert.match(boardView, /MeasuringStrategy\.Always/);
  // A release on a zone lands in that band even if the last over-change never fired.
  assert.match(boardView, /zoneKey != null && activeContainer !== zoneKey/);
});

test("Dense sub-state bands collapse behind a per-band batched Show older toggle", () => {
  assert.match(boardView, /const SUBSTATE_VISIBLE_LIMIT = \d+/);
  assert.match(boardView, /visibleNewestFirstIds/);
  assert.match(boardView, /nextVisibleCount/);
  assert.match(boardView, /Show \{Math\.min\(hidden, visibleLimit\)\} older/);
  assert.match(boardView, /Show fewer/);
});

test("Older cards stream in from the bottom via a scroll sentinel, paused during drags", () => {
  // The reveal control sits BELOW the cards and an IntersectionObserver rooted
  // at the column's scroll container auto-loads the next batch near the bottom.
  assert.match(boardView, /ref=\{sentinelRef\}/);
  assert.match(boardView, /new IntersectionObserver/);
  assert.match(boardView, /closest\("\[data-col-scroll\]"\)/);
  assert.match(boardView, /hidden <= 0 \|\| dragging/); // stable list while a card is held
  // Sentinel + button render AFTER the SortableContext card list.
  const cards = boardView.indexOf("</SortableContext>");
  const sentinel = boardView.indexOf("ref={sentinelRef}");
  assert.ok(cards !== -1 && sentinel !== -1 && sentinel > cards);
});

test("Server keeps a column grouped by sub-state band so column-wide positions stay valid", () => {
  // moveTicket must order the destination column by band before inserting, so the
  // client's grouped position index matches the server's stored order.
  assert.match(tickets, /const bandIndex = \(sub: string \| null\)/);
  assert.match(tickets, /\.sort\(\(a, b\) => a\.band - b\.band \|\| a\.ord - b\.ord\)/);
});

test("Editing a column's sub-states reconciles each ticket's stored sub-state", () => {
  assert.match(tickets, /export async function reconcileColumnSubStates\(/);
  // The one column update behind both APIs must invoke it when the band list changes.
  assert.match(boardsSvc, /if \(input\.subStates !== undefined\) await reconcileColumnSubStates\(columnId\)/);
});
