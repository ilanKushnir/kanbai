import { test } from "node:test";
import assert from "node:assert/strict";

import { HttpError } from "./api";
import { countAttempt, forgetAttempt } from "./rate-limit";

test("attempts are refused past the limit, per key, until the window passes", () => {
  const blocked = (e: unknown) => e instanceof HttpError && e.status === 429;
  const t0 = 1_000_000;
  for (let i = 0; i < 3; i++) countAttempt("a", 3, t0 + i);
  assert.throws(() => countAttempt("a", 3, t0 + 10), blocked);
  countAttempt("b", 3, t0 + 10); // someone else is unaffected
  countAttempt("a", 3, t0 + 15 * 60_000 + 1);
});

test("a correct password isn't counted", () => {
  for (let i = 0; i < 20; i++) {
    countAttempt("c", 2);
    forgetAttempt("c");
  }
});
