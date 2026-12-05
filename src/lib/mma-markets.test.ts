import assert from "node:assert/strict";
import test from "node:test";

import { isGameLineMarket } from "@/lib/market-kind";
import {
  allMmaFightMarketLabels,
  isDistanceMarket,
  isMethodMarket,
  isMmaFightMarket,
  isRoundBettingMarket,
  isTotalRoundsMarket,
  mmaMarketKeysForLabel,
  parseMethodSelection,
  parseReachRoundMarket,
  parseRoundBettingSelection,
  parseTotalRoundsSelection,
  parseYesNoSelection,
  reachRoundLabel,
} from "@/lib/mma-markets";

test("each fight market matches only its own label", () => {
  assert.ok(isDistanceMarket("Fight To Go The Distance"));
  assert.ok(isDistanceMarket("  fight to go the distance  "));
  assert.ok(!isDistanceMarket("Fight To Reach Round 2"));

  assert.ok(isTotalRoundsMarket("Total Rounds"));
  // The whole reason this registry exists: a game total is a different bet.
  assert.ok(!isTotalRoundsMarket("Total"));
  assert.ok(!isTotalRoundsMarket("Team Total"));

  assert.ok(isRoundBettingMarket("Round Betting"));
  assert.ok(isMethodMarket("Method Of Victory"));
  assert.ok(!isMethodMarket("Moneyline"));
});

test("reach-round labels round-trip and refuse round 1", () => {
  assert.equal(reachRoundLabel(3), "Fight To Reach Round 3");
  assert.equal(parseReachRoundMarket("Fight To Reach Round 3"), 3);
  assert.equal(parseReachRoundMarket("fight to reach round 5"), 5);
  // Every fight that starts reaches round 1, so no book prices it.
  assert.equal(parseReachRoundMarket("Fight To Reach Round 1"), null);
  assert.equal(parseReachRoundMarket("Fight To Reach Round 6"), null);
  assert.equal(parseReachRoundMarket("Fight To Reach Round"), null);
});

test("every registered fight label classifies as a game line, not a prop", () => {
  for (const label of allMmaFightMarketLabels()) {
    assert.ok(isMmaFightMarket(label), `${label} is not a fight market`);
    assert.ok(isGameLineMarket(label), `${label} would file as a player prop`);
    assert.ok(mmaMarketKeysForLabel(label)?.length, `${label} prices nowhere`);
  }
});

test("a non-fight market is not claimed by this registry", () => {
  for (const label of [
    "Moneyline",
    "Spread",
    "Total",
    "Team Total",
    "Points",
  ]) {
    assert.equal(isMmaFightMarket(label), false, label);
    assert.equal(mmaMarketKeysForLabel(label), null, label);
  }
});

test("yes/no selections parse only in the shapes the board writes", () => {
  assert.equal(parseYesNoSelection("Yes"), "Yes");
  assert.equal(parseYesNoSelection(" no "), "No");
  // Free text would invert the bet if we guessed: "No" is the favourite side
  // on the distance market in most fights.
  assert.equal(parseYesNoSelection("No way it goes the distance"), null);
  assert.equal(parseYesNoSelection(""), null);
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
  assert.deepEqual(parseTotalRoundsSelection("o 4.5"), {
    side: "Over",
    line: 4.5,
  });
  assert.equal(parseTotalRoundsSelection("Over 5.5"), null);
  assert.equal(parseTotalRoundsSelection("Over"), null);
});

test("round betting names a fighter and a round", () => {
  assert.deepEqual(parseRoundBettingSelection("Israel Adesanya Round 2"), {
    fighter: "Israel Adesanya",
    round: 2,
  });
  assert.deepEqual(parseRoundBettingSelection("Alatengheili round 1"), {
    fighter: "Alatengheili",
    round: 1,
  });
  assert.equal(parseRoundBettingSelection("Israel Adesanya Round 6"), null);
  assert.equal(parseRoundBettingSelection("Israel Adesanya"), null);
});

test("method selections cover both fighter and either-fighter tickets", () => {
  assert.deepEqual(parseMethodSelection("Ciryl Gane by KO/TKO"), {
    fighter: "Ciryl Gane",
    method: "KO/TKO",
  });
  assert.deepEqual(parseMethodSelection("Ciryl Gane by KO/TKO or DQ"), {
    fighter: "Ciryl Gane",
    method: "KO/TKO",
  });
  assert.deepEqual(parseMethodSelection("Ciryl Gane by Submission"), {
    fighter: "Ciryl Gane",
    method: "Submission",
  });
  assert.deepEqual(parseMethodSelection("Ciryl Gane by Decision"), {
    fighter: "Ciryl Gane",
    method: "Decision",
  });
  assert.deepEqual(parseMethodSelection("Either Fighter by Submission"), {
    fighter: null,
    method: "Submission",
  });
  assert.deepEqual(parseMethodSelection("Either by KO"), {
    fighter: null,
    method: "KO/TKO",
  });
  assert.equal(parseMethodSelection("Ciryl Gane"), null);
  assert.equal(parseMethodSelection("Ciryl Gane by armbar"), null);
});
