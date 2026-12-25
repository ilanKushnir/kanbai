import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createTicketSchema } from "@/lib/validation";

// Usability guard: a ticket can be assigned at creation time — the add-card
// composer offers board members (+ agents) and the create call carries the
// choice, so no open-the-modal-then-assign round trip is needed.
const boardView = ["board-view.tsx", "board-model.ts", "board-column.tsx", "add-card.tsx"]
  .map((f) => readFileSync(`src/components/board/${f}`, "utf8"))
  .join("\n");
const ticketsRoute = readFileSync("src/app/api/tickets/route.ts", "utf8");

test("AddCard offers an assignee picker fed by board members and agents", () => {
  assert.match(boardView, /function AddCard\(\{\s*onCreate,\s*members,\s*agents,\s*currentUser,/);
  assert.match(boardView, /assignableUsers\.map/); // board members (current user always included)
  assert.match(boardView, /setAssignee\(\{ type: "user", id: m\.id/);
  assert.match(boardView, /setAssignee\(\{ type: "agent", id: a\.id/);
});

test("handleCreate sends the chosen assignee with the create call", () => {
  assert.match(boardView, /handleCreate\(columnId: string, title: string, assignee\?: NewAssignee \| null\)/);
  assert.match(boardView, /assigneeType: assignee\.type/);
  assert.match(boardView, /assigneeUserId: assignee\.id/);
  assert.match(boardView, /assigneeAgentId: assignee\.id/);
  // The optimistic temp card shows the assignee immediately.
  assert.match(boardView, /assignee: assignee \? \{ \.\.\.assignee, avatarUrl: null \} : null/);
});

test("AddCard defaults the assignee to the current user; explicit Unassigned is sent as null", () => {
  // New cards land on the creator's plate unless they pick someone else.
  assert.match(boardView, /const selfAssignee: NewAssignee \| null = currentUser/);
  assert.match(boardView, /useState<NewAssignee \| null>\(selfAssignee\)/);
  // Picking "Unassigned" must reach the server as an explicit null, or the
  // service-level creator default would override the choice.
  assert.match(boardView, /\{ assigneeType: null \}/);
});

test("the create endpoint accepts an assignee at creation", () => {
  const parsed = createTicketSchema.safeParse({
    boardId: "brd_1",
    columnId: "col_1",
    title: "Pre-assigned",
    assigneeType: "user",
    assigneeUserId: "usr_1",
  });
  assert.equal(parsed.success, true);
  // The route hands the full input (assignee included) to the service.
  assert.match(ticketsRoute, /createTicket\(input/);
});
