import { test } from "node:test";
import assert from "node:assert/strict";
import { newFinals } from "./use-dictation";

test("each finished phrase is reported once, and guesses are left out", () => {
  const results = [
    { isFinal: true, 0: { transcript: "buy milk" } },
    { isFinal: true, 0: { transcript: " and  bread" } },
    { isFinal: false, 0: { transcript: "tomor" } },
  ];
  assert.equal(newFinals({ resultIndex: 0, results: results.slice(0, 1) }), "buy milk");
  assert.equal(newFinals({ resultIndex: 1, results }), "and bread");
});
