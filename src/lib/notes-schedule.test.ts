import { test } from "node:test";
import assert from "node:assert/strict";

import {
  addDays,
  buildSchedule,
  isSectionVisibleNote,
  noteSectionKey,
  ymd,
} from "@/lib/notes-schedule";

test("noteSectionKey rolls concrete days forward at midnight", () => {
  const before = buildSchedule(new Date(2026, 5, 20, 23, 59, 0), 0);
  const after = buildSchedule(new Date(2026, 5, 21, 0, 1, 0), 0);

  const tomorrowNote = { scheduledDay: "2026-06-21", bucket: "tomorrow" };
  assert.equal(noteSectionKey(before, tomorrowNote), "day:2026-06-21");
  assert.equal(noteSectionKey(after, tomorrowNote), "today");

  const todayNote = { scheduledDay: "2026-06-20", bucket: "today" };
  assert.equal(noteSectionKey(before, todayNote), "today");
  assert.equal(noteSectionKey(after, todayNote), "today");
});

test("noteSectionKey rolls coarse future buckets back to Unsorted on their boundary", () => {
  const sunday = buildSchedule(new Date(2026, 5, 21, 0, 1, 0), 0);
  assert.equal(noteSectionKey(sunday, { scheduledDay: "2026-06-21", bucket: "next_week" }), "general");

  const firstOfMonth = buildSchedule(new Date(2026, 6, 1, 0, 1, 0), 0);
  assert.equal(noteSectionKey(firstOfMonth, { scheduledDay: "2026-07-01", bucket: "next_month" }), "general");
});


test("notes cover every future schedule boundary", () => {
  const schedule = buildSchedule(new Date(2026, 5, 17, 10, 0, 0), 0);

  const cases: Array<[string, string]> = [
    ["2026-06-29", "later_this_month"],
    ["2026-07-01", "next_month"],
    ["2026-08-01", "long_term"],
  ];

  for (const [day, section] of cases) {
    assert.equal(noteSectionKey(schedule, { scheduledDay: day, bucket: "next_month" }), section);
  }
});

test("later future section labels are present and quiet sections are addressable", () => {
  const schedule = buildSchedule(new Date(2026, 5, 17, 10, 0, 0), 0);
  assert.ok(schedule.sections.some((s) => s.key === "later_this_month" && s.label === "Later this month"));
  assert.ok(schedule.sections.some((s) => s.key === "long_term" && s.label === "Long term"));
  assert.equal(schedule.sections.find((s) => s.day === "2026-06-18")?.label, "Tomorrow");
});

test("isSectionVisibleNote keeps active notes and notes done today, sweeps the rest", () => {
  const today = "2026-06-21";
  // Active notes always occupy their section.
  assert.equal(isSectionVisibleNote({ status: "inbox", doneOn: null }, today), true);
  assert.equal(isSectionVisibleNote({ status: "sorted", doneOn: null }, today), false);
  // Done *today* stays in its section (sunk to the bottom).
  assert.equal(isSectionVisibleNote({ status: "inbox", doneOn: today }, today), true);
  // Done on an earlier day is swept out by next-day archival.
  assert.equal(isSectionVisibleNote({ status: "inbox", doneOn: "2026-06-20" }, today), false);
  // Notes that left the inbox (sorted into a ticket, archived) never reappear.
  assert.equal(isSectionVisibleNote({ status: "sorted", doneOn: null }, today), false);
  assert.equal(isSectionVisibleNote({ status: "archived", doneOn: today }, today), false);
});

test("a note done today sinks to the bottom of its own section but stays visible", () => {
  const today = "2026-06-21";
  const schedule = buildSchedule(new Date(2026, 5, 21, 10, 0, 0), 0);
  const make = (over: Partial<{ status: string; doneOn: string | null; scheduledDay: string | null; position: number; createdAt: string }>) => ({
    status: "inbox",
    doneOn: null,
    scheduledDay: today,
    position: 0,
    createdAt: "2026-06-21T08:00:00.000Z",
    ...over,
  });
  const active = make({ position: 1 });
  const doneToday = make({ position: 0, doneOn: today });

  // Both classify into Today...
  assert.equal(noteSectionKey(schedule, active), "today");
  assert.equal(noteSectionKey(schedule, doneToday), "today");
  // ...and both are still in play today.
  assert.equal(isSectionVisibleNote(active, today), true);
  assert.equal(isSectionVisibleNote(doneToday, today), true);
});

test("a future note done today stays within its future section", () => {
  const today = "2026-06-21";
  const schedule = buildSchedule(new Date(2026, 5, 21, 10, 0, 0), 0);
  const futureDone = { status: "inbox", doneOn: today, scheduledDay: "2026-07-15", bucket: "next_month" };
  assert.equal(isSectionVisibleNote(futureDone, today), true);
  assert.equal(noteSectionKey(schedule, futureDone), "next_month");
});

test("late in a month the schedule omits later_this_month — consumers must treat it as optional", () => {
  // 2026-07-18 is a Saturday. With a Sunday week start the day slots roll
  // forward through Jul 24, so next week ends Jul 31 and the "later this
  // month" range is empty — buildSchedule omits the section entirely. The UI
  // must not assume it exists (it crashed on exactly this schedule).
  const schedule = buildSchedule(new Date(2026, 6, 18, 10, 0, 0), 0);
  assert.equal(
    schedule.sections.some((s) => s.kind === "later_this_month"),
    false,
    "later_this_month should be omitted when next week reaches the month boundary",
  );

  // Every other kind is still guaranteed present — the UI may rely on those.
  for (const kind of ["general", "today", "next_week", "next_month", "long_term"]) {
    assert.ok(schedule.sections.some((s) => s.kind === kind), `${kind} must always exist`);
  }

  // And no scheduledDay classifies into the missing section: every day for the
  // next two months lands in a container that actually exists.
  const keys = new Set(schedule.sections.map((s) => s.key));
  for (let i = 0; i <= 62; i++) {
    const key = schedule.classify(ymd(addDays(new Date(2026, 6, 18), i)));
    assert.ok(keys.has(key), `day +${i} classified into missing section "${key}"`);
  }
});

test("every section's drop day classifies back into that same section, all year, any week start", () => {
  // The regression this guards: late in a month, "Next month"'s day (the 1st)
  // could classify as next_week/a weekday slot, and "Later this month"'s range
  // could be empty — a dropped note teleported into a different section.
  for (let offset = 0; offset < 365; offset++) {
    const now = new Date(2026, 0, 1 + offset, 12);
    for (const weekStartsOn of [0, 1]) {
      const schedule = buildSchedule(now, weekStartsOn);
      for (const s of schedule.sections) {
        assert.equal(
          schedule.classify(s.day),
          s.key,
          `${now.toDateString()} (week starts ${weekStartsOn}): section ${s.key} day ${s.day} classified as ${schedule.classify(s.day)}`,
        );
      }
    }
  }
});

test("coarse buckets carry real landing-date sublabels so drops are predictable", () => {
  // Mid-month: later_this_month exists and every coarse bucket shows its dates.
  const schedule = buildSchedule(new Date(2026, 5, 10), 0); // Wed Jun 10, 2026
  const byKey = new Map(schedule.sections.map((s) => [s.key, s]));
  assert.ok(byKey.get("next_week")?.sublabel?.includes("–"), "next_week shows its date range");
  assert.ok(byKey.get("later_this_month")?.sublabel?.includes("–"), "later_this_month shows its date range");
  assert.match(byKey.get("next_month")?.sublabel ?? "", /^from /);
  assert.match(byKey.get("long_term")?.sublabel ?? "", /^from /);
});

test("every future day classifies into a section that exists (no scheduling gaps)", () => {
  // Sweep todays across month boundaries and week positions; every day in the
  // next ~4 months must land in a rendered section. This is the guard against
  // a dead zone between Next week and Next month.
  const starts = [
    new Date(2026, 0, 1),
    new Date(2026, 5, 10),
    new Date(2026, 5, 28),
    new Date(2026, 6, 31),
    new Date(2026, 11, 30),
  ];
  for (const start of starts) {
    for (const weekStartsOn of [0, 1]) {
      const schedule = buildSchedule(start, weekStartsOn);
      const keys = new Set(schedule.sections.map((s) => s.key));
      for (let i = 0; i <= 120; i++) {
        const day = ymd(addDays(start, i));
        const key = schedule.classify(day);
        assert.ok(keys.has(key), `day ${day} (today=${ymd(start)}) classified into missing section ${key}`);
      }
    }
  }
});
