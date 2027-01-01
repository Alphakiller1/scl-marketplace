import assert from "node:assert/strict";
import { test } from "node:test";
import {
  receiptDetails,
  receiptSlides,
  type SocialReceipt,
} from "@/lib/social-receipt";
import { receiptTeam } from "@/lib/receipt-team";

const leg = {
  sport: "NBA",
  league: null,
  selection: "Under 221.5",
  side: "Under",
  market: "Total",
  oddsAmerican: -110,
  eventLabel: null,
  homeTeam: "Boston Celtics",
  awayTeam: "New York Knicks",
  eventStartsAt: new Date("2026-12-26T01:00:00Z"),
  book: "draftkings",
};
const sample: SocialReceipt = {
  handle: "demo",
  name: "demo",
  avatarUrl: null,
  today: "2026-12-25",
  createdAt: new Date("2026-12-24T22:00:00Z"),
  odds: -110,
  units: 2,
  profitUnits: null,
  outcome: "PENDING",
  verified: false,
  legs: [leg],
};
test("Receipts distinguish potential profit from recorded net, including zero", () => {
  const pending = receiptDetails(sample);
  assert.equal(pending.metrics[2]?.label, "TO WIN");
  assert.equal(pending.metrics[2]?.value, "1.82U");
  assert.equal(pending.trust, "Recorded pick");
  assert.match(
    pending.caption,
    /New York Knicks @ Boston Celtics · Dec 25, 2026/,
  );
  assert.match(
    pending.caption,
    /https:\/\/sportscappersleaderboard.com\/cappers\/demo/,
  );
  for (const [outcome, profitUnits, value] of [
    ["PUSH", 0, "0U"],
    ["VOID", 0, "0U"],
    ["LOSS", -2, "-2U"],
    ["WIN", 1.2, "+1.20U"],
  ] as const) {
    const d = receiptDetails({ ...sample, outcome, profitUnits });
    assert.equal(d.metrics[2]?.label, "NET UNITS");
    assert.equal(d.metrics[2]?.value, value);
  }
});
test("Parlays use the ticket price and stake once and never export notes", () => {
  const ticket = {
    ...sample,
    odds: 300,
    verified: true,
    notes: "secret",
    legs: [leg, { ...leg, book: "fanduel", selection: "Over 200.5" }],
  };
  const d = receiptDetails(ticket);
  assert.equal(d.book, "Mixed books");
  assert.equal(d.trust, "Odds verified");
  assert.equal(d.metrics[2]?.value, "6U");
  assert.equal(d.caption.match(/STAKE/g)?.length, 1);
  assert.doesNotMatch(d.caption, /secret/);
  assert.match(d.caption, /Over 200.5/);
  assert.equal(
    receiptDetails({ ...ticket, odds: null }).metrics[2]?.value,
    "—",
  );
});
test("All legs appear once and in order in at most two images", () => {
  for (let n = 1; n <= 12; n++) {
    const slides = receiptSlides(n);
    assert.equal(slides.length, n > 6 ? 2 : 1);
    const all = Array.from({ length: n }, (_, i) => i);
    assert.deepEqual(
      slides.flatMap(({ start, end }) => all.slice(start, end)),
      all,
    );
    assert.ok(slides.every(({ start, end }) => end - start <= 6));
  }
});
test("Only attributed sides get team marks", () => {
  assert.equal(receiptTeam(leg), null);
  assert.ok(receiptTeam({ ...leg, side: "Boston Celtics" })?.logoUrl);
  assert.ok(
    receiptTeam({
      ...leg,
      market: "Team Total",
      selection: "Boston Celtics Under 113.5",
    })?.logoUrl,
  );
  assert.equal(
    receiptTeam({
      ...leg,
      market: "Points",
      selection: "Example Player Under 10.5",
    }),
    null,
  );
});
