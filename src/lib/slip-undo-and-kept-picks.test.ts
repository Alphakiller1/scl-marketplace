import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildBulkSinglesReceipt } from "@/lib/bulk-plays";
import { moveKey } from "@/lib/odds-movement";
import { selectionsAfterBulkSubmit, toSlipSelection } from "@/lib/slip";
import { submissionReceiptCopy } from "@/lib/verification";

function teamTotal(club: string, units = 1) {
  return toSlipSelection(
    {
      eventId: "evt",
      eventStartsAt: "2099-01-01T00:00:00Z",
      sport: "MLB",
      market: "Team Total",
      selection: `${club} Over 2.5`,
      side: "Over",
      line: 2.5,
      oddsAmerican: club === "Brewers" ? -110 : -120,
      book: "fanduel",
    },
    units,
  );
}

test("a partly logged batch keeps only the picks that were not logged", () => {
  const brewers = teamTotal("Brewers", 3);
  const cubs = { ...teamTotal("Cubs", 2), notes: "Bullpen game" };
  // The reason positions are used: these two lines share a key.
  assert.equal(moveKey(brewers), moveKey(cubs));

  const submitted = [brewers.id, cubs.id];
  assert.deepEqual(selectionsAfterBulkSubmit([brewers, cubs], submitted, [1]), [
    cubs,
  ]);
  assert.deepEqual(
    selectionsAfterBulkSubmit([brewers, cubs], submitted, []),
    [],
  );
});

test("a pick added while the batch was saving stays in the slip", () => {
  const brewers = teamTotal("Brewers");
  const cubs = teamTotal("Cubs");
  assert.deepEqual(
    selectionsAfterBulkSubmit([brewers, cubs], [brewers.id], []),
    [cubs],
  );
});

test("the receipt says unlogged picks are still in the slip", () => {
  const receipt = buildBulkSinglesReceipt({
    picks: [],
    attemptedCount: 2,
    writtenMoveKeys: [],
    unwrittenIndexes: [1],
    failed: [{ kind: "failed", selection: "Cubs Over 2.5", reason: "started" }],
  });
  assert.deepEqual(receipt.unwrittenIndexes, [1]);
  assert.match(submissionReceiptCopy(receipt).statusLine, /kept in your slip/);
});

test("a bulk write never looks lines up by their shared key", () => {
  const action = readFileSync("src/lib/actions/play.action.ts", "utf8");
  assert.match(action, /for \(const ready of readyWrites\)/);
  assert.doesNotMatch(action, /readyByKey/);
});

test("a selected chip can be tapped again to remove it", () => {
  const chip = readFileSync("src/components/scl/market-chip.tsx", "utf8");
  assert.match(chip, /disabled=\{disabled \|\| missing\}/);
  const entry = readFileSync(
    "src/components/scl/unified-pick-entry.tsx",
    "utf8",
  );
  assert.match(entry, /onPick=\{togglePick\}/);
});
