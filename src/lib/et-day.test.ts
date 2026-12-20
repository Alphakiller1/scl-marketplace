import assert from "node:assert/strict";
import test from "node:test";

import { etDayBounds, formatEtInstant } from "@/lib/et-day";

test("etDayBounds returns exclusive Eastern midnight endpoints", () => {
  const summer = etDayBounds(0, new Date("2026-08-17T16:00:00Z"));
  assert.equal(summer.start.toISOString(), "2026-08-17T04:00:00.000Z");
  assert.equal(summer.end.toISOString(), "2026-08-18T04:00:00.000Z");

  const winter = etDayBounds(0, new Date("2026-01-17T16:00:00Z"));
  assert.equal(winter.start.toISOString(), "2026-01-17T05:00:00.000Z");
  assert.equal(winter.end.toISOString(), "2026-01-18T05:00:00.000Z");
});

test("etDayBounds(-1) is the previous Eastern calendar day", () => {
  const yesterday = etDayBounds(-1, new Date("2026-08-17T16:00:00Z"));
  assert.equal(yesterday.start.toISOString(), "2026-08-16T04:00:00.000Z");
  assert.equal(yesterday.end.toISOString(), "2026-08-17T04:00:00.000Z");
});

test("etDayBounds keeps a 23-hour Eastern day across the spring DST change", () => {
  const spring = etDayBounds(-1, new Date("2026-03-09T04:30:00Z"));
  assert.equal(spring.start.toISOString(), "2026-03-08T05:00:00.000Z");
  assert.equal(spring.end.toISOString(), "2026-03-09T04:00:00.000Z");
});

test("a night tip-off is named by the day it was played, not its UTC day", () => {
  // Mississippi Valley State at Mississippi State, played the evening of
  // Dec 15. ESPN and our own Play row both store 2026-12-16T00:30:00Z, and
  // printing that instant raw is what made the card read as Dec 16.
  assert.equal(
    formatEtInstant("2026-12-16T00:30:00.000Z"),
    "Dec 15, 2026, 7:30 PM EST",
  );
});

test("formatEtInstant takes a Date, names the summer zone, and refuses junk", () => {
  assert.equal(
    formatEtInstant(new Date("2026-08-18T00:30:00.000Z")),
    "Aug 17, 2026, 8:30 PM EDT",
  );
  assert.equal(formatEtInstant(null), null);
  assert.equal(formatEtInstant(undefined), null);
  assert.equal(formatEtInstant("not a date"), null);
});
