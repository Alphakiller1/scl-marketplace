import assert from "node:assert/strict";
import test from "node:test";

import {
  firstHalfMarketKeysForSport,
  isPeriodMarket,
  parsePeriodMarket,
  periodMarketKey,
  periodMarketKeysForLabel,
  periodMarketKeysForSport,
  periodMarketLabel,
  PERIOD_MARKET_LABEL,
  segmentShortLabel,
} from "@/lib/period-markets";
import {
  expandedBoardMarkets,
  marketKeysForMarket,
  verificationMarkets,
} from "@/lib/odds-verify";

test("period market keys match the Odds API naming", () => {
  assert.equal(periodMarketKey(5, "moneyline"), "h2h_1st_5_innings");
  assert.equal(periodMarketKey(3, "spread"), "spreads_1st_3_innings");
  assert.equal(periodMarketKey(7, "total"), "totals_1st_7_innings");
});

test("MLB requests F3/F5/F7 across all three kinds; other sports request none", () => {
  const mlb = verificationMarkets("MLB");
  for (const innings of [3, 5, 7]) {
    for (const kind of ["moneyline", "spread", "total"] as const) {
      assert.ok(
        mlb.includes(periodMarketKey(innings as 3 | 5 | 7, kind)),
        `MLB should request ${periodMarketKey(innings as 3 | 5 | 7, kind)}`,
      );
    }
    assert.ok(
      mlb.includes(`alternate_spreads_1st_${innings}_innings`),
      `MLB should request alternate F${innings} spreads`,
    );
    assert.ok(
      mlb.includes(`alternate_totals_1st_${innings}_innings`),
      `MLB should request alternate F${innings} totals`,
    );
  }
  // Full-game markets are still there — period markets are additive.
  assert.ok(mlb.includes("h2h") && mlb.includes("alternate_totals"));
  // Clock sports get halves instead of innings, never both.
  assert.ok(!verificationMarkets("NBA").some((m) => m.includes("_innings")));
  assert.deepEqual(periodMarketKeysForSport("NBA"), [
    "h2h_h1",
    "spreads_h1",
    "alternate_spreads_h1",
    "totals_h1",
    "alternate_totals_h1",
    "h2h_h2",
    "spreads_h2",
    "alternate_spreads_h2",
    "totals_h2",
    "alternate_totals_h2",
  ]);
  // Hockey has periods, not halves — it gets neither.
  assert.deepEqual(periodMarketKeysForSport("NHL"), []);
});

test("stored labels round-trip back to their market key", () => {
  const label = periodMarketLabel(5, "moneyline");
  assert.equal(label, "1st 5 Innings Moneyline");
  assert.deepEqual(periodMarketKeysForLabel(label), ["h2h_1st_5_innings"]);
  assert.deepEqual(marketKeysForMarket(label), ["h2h_1st_5_innings"]);
  assert.deepEqual(marketKeysForMarket(periodMarketLabel(3, "total")), [
    "totals_1st_3_innings",
    "alternate_totals_1st_3_innings",
  ]);
});

test("period markets do not collide with the full-game market mapping", () => {
  assert.deepEqual(marketKeysForMarket("Moneyline"), ["h2h"]);
  assert.deepEqual(marketKeysForMarket("Total"), [
    "totals",
    "alternate_totals",
  ]);
  assert.equal(parsePeriodMarket("Moneyline"), null);
  assert.equal(parsePeriodMarket("Total"), null);
  assert.equal(parsePeriodMarket("Strikeouts"), null);
  assert.equal(isPeriodMarket("Spread"), false);
});

test("parsePeriodMarket also recognizes the shapes legacy imports produced", () => {
  // These carried over from the old platform and must not be mistaken for
  // full-game markets by the grader.
  assert.deepEqual(parsePeriodMarket("First Five Innings"), {
    innings: 5,
    kind: null,
  });
  assert.deepEqual(parsePeriodMarket("F5 ML"), {
    innings: 5,
    kind: "moneyline",
  });
  assert.deepEqual(parsePeriodMarket("1st 3 Innings Run Line"), {
    innings: 3,
    kind: "spread",
  });
  assert.equal(isPeriodMarket("First Five Innings"), true);
});

test("the first inning is its own segment, spelled singular", () => {
  const mlb = verificationMarkets("MLB");
  assert.ok(mlb.includes("h2h_1st_1_innings"));
  assert.ok(mlb.includes("totals_1st_1_innings"));
  // The featured F1 run line is not offered by US books, but the alternate
  // ladder is; both are requested and the absent one is simply never billed.
  assert.ok(mlb.includes("spreads_1st_1_innings"));
  assert.ok(mlb.includes("alternate_totals_1st_1_innings"));

  // "1st 1 Innings Moneyline" is what the general form would produce, and it
  // would be the stored label on a public record.
  const label = periodMarketLabel(1, "moneyline");
  assert.equal(label, "1st Inning Moneyline");
  assert.deepEqual(parsePeriodMarket(label), { innings: 1, kind: "moneyline" });
  assert.deepEqual(periodMarketKeysForLabel(label), ["h2h_1st_1_innings"]);
  assert.deepEqual(marketKeysForMarket(periodMarketLabel(1, "total")), [
    "totals_1st_1_innings",
    "alternate_totals_1st_1_innings",
  ]);

  // The singular form must not swallow the counted ones, or an F5 pick would
  // grade on the first inning alone.
  assert.deepEqual(parsePeriodMarket("1st 5 Innings Total"), {
    innings: 5,
    kind: "total",
  });
  // Not "F1" — that reads as Formula 1 on a multi-sport board.
  assert.equal(segmentShortLabel(label), "1st Inn ML");
  assert.equal(segmentShortLabel("1st 5 Innings Total"), "F5 Total");
});

test("CFL and the other clock sports offer half lines", () => {
  const cfl = periodMarketKeysForSport("CFL");
  assert.ok(cfl.includes("h2h_h1") && cfl.includes("totals_h2"));
  assert.ok(verificationMarkets("CFL").includes("spreads_h1"));

  // Halves are recognised as partial-game markets, so they can never be
  // settled on a full-game score — but they carry no innings count.
  assert.deepEqual(parsePeriodMarket("1st Half Moneyline"), {
    innings: 0,
    kind: "moneyline",
  });
  assert.equal(isPeriodMarket("2nd Half Total"), true);
  // Full-game markets stay untouched.
  assert.equal(parsePeriodMarket("Moneyline"), null);
});

test("half lines get a half label, not F0", () => {
  // periodMarketShortLabel takes an innings count, and a half has none — so
  // passing its 0 through rendered every CFL half chip as "F0 ML".
  assert.equal(segmentShortLabel("1st Half Moneyline"), "H1 ML");
  assert.equal(segmentShortLabel("2nd Half Total"), "H2 Total");
  assert.equal(segmentShortLabel("1st Half Spread"), "H1 Spread");
  // Innings segments keep their existing form.
  assert.equal(segmentShortLabel("1st 5 Innings Moneyline"), "F5 ML");
  assert.equal(segmentShortLabel("1st 3 Innings Total"), "F3 Total");
  // Full-game markets pass through untouched.
  assert.equal(segmentShortLabel("Moneyline"), "Moneyline");
});

test("CFL first-half keys round-trip to a priceable market key", () => {
  assert.deepEqual(periodMarketKeysForLabel("1st Half Moneyline"), ["h2h_h1"]);
  assert.deepEqual(periodMarketKeysForLabel("1st Half Spread"), [
    "spreads_h1",
    "alternate_spreads_h1",
  ]);
  assert.deepEqual(periodMarketKeysForLabel("2nd Half Total"), [
    "totals_h2",
    "alternate_totals_h2",
  ]);
  assert.deepEqual(marketKeysForMarket("1st Half Moneyline"), ["h2h_h1"]);
});

test("the first-half helper returns one half, and only for half sports", () => {
  assert.deepEqual(firstHalfMarketKeysForSport("NCAAB"), [
    "h2h_h1",
    "spreads_h1",
    "alternate_spreads_h1",
    "totals_h1",
    "alternate_totals_h1",
  ]);
  // Case and padding come from stored sport strings, not from us.
  assert.deepEqual(
    firstHalfMarketKeysForSport(" ncaab "),
    firstHalfMarketKeysForSport("NCAAB"),
  );
  // Baseball has innings, not halves.
  assert.deepEqual(firstHalfMarketKeysForSport("MLB"), []);
  assert.deepEqual(firstHalfMarketKeysForSport("TENNIS"), []);
  // The full helper still offers both halves to the sports that buy them.
  assert.ok(
    periodMarketKeysForSport("NFL").some((key) => key.endsWith("_h2")),
    "NFL must keep its second half",
  );
});

/**
 * The rule from AGENTS.md: never cache a market the deployed build cannot
 * grade. An unrecognised label falls through to the FULL-GAME resolver, so a
 * first-half spread would be settled against the final score — a wrong W/L on
 * a public, verified record.
 */
test("every half line NCAAB buys is recognised as a period market", () => {
  const halfKeys = expandedBoardMarkets("NCAAB").filter((key) =>
    /_h[12]$/.test(key),
  );
  assert.ok(halfKeys.length > 0, "NCAAB should request half lines");

  for (const key of halfKeys) {
    const label = PERIOD_MARKET_LABEL[key];
    assert.ok(label, `${key} has no stored label`);
    // Recognised as a period market => never settled on the full-game score.
    assert.ok(
      isPeriodMarket(label),
      `${label} would be graded against the full game`,
    );
    // `innings: 0` is how a half is marked: a segment that is not an innings
    // count. A positive value here would send it to the innings resolver.
    assert.equal(parsePeriodMarket(label)?.innings, 0);
    // And it must price back to the key it came from, or verification cannot
    // find the line the pick was logged at and silently self-reports it.
    assert.ok(
      marketKeysForMarket(label).includes(key),
      `${label} does not price against ${key}`,
    );
  }
});
