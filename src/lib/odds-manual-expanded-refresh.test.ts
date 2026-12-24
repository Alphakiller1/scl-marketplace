import assert from "node:assert/strict";
import test from "node:test";

import {
  populateFailureReason,
  selectExpandedSlateEvents,
} from "@/lib/manual-odds-population";
import type { OddsEvent } from "@/lib/odds-board";
import { manualPropAskDue } from "@/lib/odds-event-buy-budget";
import { kickingGapMarkets } from "@/lib/odds-market-coverage";
import { expandedBoardMarkets } from "@/lib/odds-verify";

// The owner's failed NBA runs: 4:18 PM ET on Christmas Eve.
const NOW = new Date("2026-12-24T21:18:27Z");
const game = (id: string, commenceTime: string): OddsEvent => ({
  id,
  sport: "NBA",
  home: "Home",
  away: "Away",
  commenceTime,
  selections: [],
});
const slate = [
  game("noon", "2026-12-25T17:00:00Z"),
  game("night", "2026-12-26T01:00:00Z"),
  game("later", "2026-12-27T01:00:00Z"),
];
const ids = (options?: { manual?: boolean }) =>
  selectExpandedSlateEvents(
    slate,
    ["today", "tomorrow"],
    NOW,
    "NBA",
    options,
  ).map((event) => event.id);

test("a manual NBA run reaches tomorrow's games; the schedule still waits", () => {
  assert.deepEqual(ids(), []);
  assert.deepEqual(ids({ manual: true }), ["noon", "night"]);
});

test("a manual run may re-ask a weekly sport's boards days out", () => {
  const sunday = "2026-12-27T18:00:00Z";
  const now = NOW.getTime();
  assert.equal(manualPropAskDue([], now, sunday), false);
  assert.equal(manualPropAskDue([], now, sunday, true), true);
  assert.equal(manualPropAskDue([now - 60_000], now, sunday, true), false);
});

test("an NFL board without FG Made asks for the kicking keys only", () => {
  const wanted = expandedBoardMarkets("NFL");
  const propMarkets = ["Passing Yds", "Receptions"];
  assert.deepEqual(kickingGapMarkets({ sport: "NFL", propMarkets }, wanted), [
    "player_field_goals",
    "player_field_goals_alternate",
  ]);
  assert.equal(
    kickingGapMarkets({ sport: "NFL", propMarkets: ["FG Made"] }, wanted),
    null,
  );
  assert.equal(
    kickingGapMarkets({ sport: "NFL", propMarkets }, ["player_pass_yds"]),
    null,
  );
});

test("an empty slate is explained instead of blamed on the provider", () => {
  assert.match(
    populateFailureReason({
      expandedReady: false,
      surfaceRefreshed: true,
      sports: ["NBA"],
    }),
    /No NBA games are open/,
  );
});
