import assert from "node:assert/strict";
import test from "node:test";

import { isGameLineMarket } from "@/lib/market-kind";
import {
  allMmaRoundMarketLabels,
  isDistanceMarket,
  isMmaRoundMarket,
  isRoundBettingMarket,
  isTotalRoundsMarket,
  parseReachRoundMarket,
  parseRoundBettingSelection,
  parseTotalRoundsSelection,
  parseYesNoSelection,
  reachRoundLabel,
} from "@/lib/mma-round-markets";
import { MMA_WINNING_METHOD } from "@/lib/mma-winning-method";

test("each rounds market matches only its own label", () => {
  assert.ok(isTotalRoundsMarket("Total Rounds"));
  // The whole reason this registry exists: a game total is a different bet.
  assert.ok(!isTotalRoundsMarket("Total"));
  assert.ok(!isTotalRoundsMarket("Team Total"));

  assert.ok(isDistanceMarket("Fight To Go The Distance"));
  assert.ok(isRoundBettingMarket("Round Betting"));
  assert.ok(!isRoundBettingMarket("Moneyline"));
});

test("the method market stays with mma-winning-method, not here", () => {
  // Main already ships "Winning Method" with its own parser and grading. A
  // second method market would compete with it for the same picks.
  assert.equal(isMmaRoundMarket(MMA_WINNING_METHOD), false);
  assert.ok(!allMmaRoundMarketLabels().includes(MMA_WINNING_METHOD));
});

test("reach-round labels round-trip and refuse round 1", () => {
  assert.equal(reachRoundLabel(3), "Fight To Reach Round 3");
  assert.equal(parseReachRoundMarket("Fight To Reach Round 3"), 3);
  // Every bout that starts reaches round 1, so no book prices it.
  assert.equal(parseReachRoundMarket("Fight To Reach Round 1"), null);
  assert.equal(parseReachRoundMarket("Fight To Reach Round 6"), null);
});

test("every registered label classifies as a game line, not a prop", () => {
  for (const label of allMmaRoundMarketLabels()) {
    assert.ok(isMmaRoundMarket(label), `${label} is not a rounds market`);
    assert.ok(isGameLineMarket(label), `${label} would file as a player prop`);
  }
});

test("a non-rounds market is not claimed by this registry", () => {
  for (const label of ["Moneyline", "Spread", "Total", "Team Total"]) {
    assert.equal(isMmaRoundMarket(label), false, label);
  }
});

test("yes/no selections parse only in the shapes the board writes", () => {
  assert.equal(parseYesNoSelection("Yes"), "Yes");
  assert.equal(parseYesNoSelection(" no "), "No");
  // A guess would invert the bet: "No" is the favourite side on the distance
  // market in most bouts.
  assert.equal(parseYesNoSelection("No way it goes the distance"), null);
});

test("total rounds selections parse the line in rounds", () => {
  assert.deepEqual(parseTotalRoundsSelection("Over 2.5"), {
    side: "Over",
    line: 2.5,
  });
  assert.deepEqual(parseTotalRoundsSelection("under 1.5 rounds"), {
    side: "Under",
    line: 1.5,
  });
  assert.equal(parseTotalRoundsSelection("Over 5.5"), null);
  assert.equal(parseTotalRoundsSelection("Over"), null);
});

test("round betting names a fighter and a round", () => {
  assert.deepEqual(parseRoundBettingSelection("Israel Adesanya Round 2"), {
    fighter: "Israel Adesanya",
    round: 2,
  });
  assert.equal(parseRoundBettingSelection("Israel Adesanya Round 6"), null);
  assert.equal(parseRoundBettingSelection("Israel Adesanya"), null);
});
