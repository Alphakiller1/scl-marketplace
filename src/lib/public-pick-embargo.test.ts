import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  maskPublicPick,
  parlayEmbargoStart,
  PUBLIC_PICK_EMBARGO_MS,
  publicPickEmbargoState,
} from "@/lib/public-pick-embargo";

const START = new Date("2026-08-04T23:00:00.000Z");

test("pending picks remain sealed until 90 minutes after event start", () => {
  const before = publicPickEmbargoState(
    { outcome: "PENDING", eventStartsAt: START },
    new Date(START.getTime() + PUBLIC_PICK_EMBARGO_MS - 1),
  );
  const atRelease = publicPickEmbargoState(
    { outcome: "PENDING", eventStartsAt: START },
    new Date(START.getTime() + PUBLIC_PICK_EMBARGO_MS),
  );

  assert.equal(before.isEmbargoed, true);
  assert.equal(
    before.embargoedUntil?.toISOString(),
    "2026-08-05T00:30:00.000Z",
  );
  assert.equal(atRelease.isEmbargoed, false);
});

test("pending picks without a confirmed start fail closed", () => {
  assert.deepEqual(
    publicPickEmbargoState({ outcome: "PENDING", eventStartsAt: null }),
    { isEmbargoed: true, embargoedUntil: null },
  );
});

test("settled picks are never embargoed", () => {
  assert.deepEqual(
    publicPickEmbargoState({ outcome: "WIN", eventStartsAt: START }),
    { isEmbargoed: false, embargoedUntil: null },
  );
});

test("an embargoed prop hides its market as well as its selection", () => {
  const prop = { selection: "Joe Burrow Over 265.5", market: "Passing Yds" };
  assert.deepEqual(maskPublicPick(prop, true), {
    selection: "Pick hidden",
    market: "",
  });
  assert.deepEqual(maskPublicPick(prop, false), prop);
});

test("the profile history query masks picks through the shared helper", () => {
  const source = readFileSync("src/lib/queries/capper.ts", "utf8");
  assert.match(source, /\.\.\.maskPublicPick\(row, embargo\.isEmbargoed\)/);
});

test("a parlay stays sealed until 90 minutes after its LAST leg starts", () => {
  const nextDay = new Date(START.getTime() + 24 * 60 * 60_000);
  const eventStartsAt = parlayEmbargoStart([
    { eventStartsAt: nextDay },
    { eventStartsAt: START },
  ]);
  assert.equal(eventStartsAt?.getTime(), nextDay.getTime());

  const afterFirstLeg = new Date(START.getTime() + PUBLIC_PICK_EMBARGO_MS);
  const afterLastLeg = new Date(nextDay.getTime() + PUBLIC_PICK_EMBARGO_MS);
  const ticket = { outcome: "PENDING", eventStartsAt };
  assert.equal(publicPickEmbargoState(ticket, afterFirstLeg).isEmbargoed, true);
  assert.equal(publicPickEmbargoState(ticket, afterLastLeg).isEmbargoed, false);
});

test("a parlay with an unknown leg start, or no legs, stays sealed", () => {
  assert.equal(
    parlayEmbargoStart([{ eventStartsAt: START }, { eventStartsAt: null }]),
    null,
  );
  assert.equal(parlayEmbargoStart([]), null);
});

test("the profile history query seals parlays on their last leg", () => {
  const source = readFileSync("src/lib/queries/capper.ts", "utf8");
  assert.match(source, /eventStartsAt: parlayEmbargoStart\(row\.legs\)/);
});
