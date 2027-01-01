import assert from "node:assert/strict";
import { test } from "node:test";

import { recapCallbackNotice } from "@/lib/recap-publishing-notices";

test("no code means no banner", () => {
  assert.equal(recapCallbackNotice(undefined, undefined, undefined), null);
});

test("an unknown code is ignored rather than echoed", () => {
  // The code arrives in a query string anyone can edit; rendering it back
  // would put arbitrary text in an admin banner.
  assert.equal(recapCallbackNotice("whatever", undefined, undefined), null);
});

test("a successful connect reads as success and names the handle", () => {
  const notice = recapCallbackNotice("connected", "SportsCappersLB", undefined);
  assert.equal(notice?.tone, "ok");
  assert.match(notice.body, /@SportsCappersLB/);
});

test("a partial connect is a problem, not a success", () => {
  // Posting without `media` drops the graphic, so this must not read as done.
  const notice = recapCallbackNotice("connected-partial", "x", undefined);
  assert.equal(notice?.tone, "bad");
});

test("every failure code reports a reason the owner can act on", () => {
  for (const code of [
    "denied",
    "not-configured",
    "state-missing",
    "state-mismatch",
    "exchange-failed",
  ]) {
    const notice = recapCallbackNotice(code, undefined, undefined);
    assert.equal(notice?.tone, "bad", code);
    assert.ok(notice.body.length > 20, code);
  }
});

test("provider text is truncated rather than trusted", () => {
  const notice = recapCallbackNotice(
    "exchange-failed",
    undefined,
    "e".repeat(500),
  );
  assert.ok(notice);
  assert.ok(!notice.body.includes("e".repeat(161)));
});
