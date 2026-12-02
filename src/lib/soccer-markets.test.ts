import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isGameLineMarket } from "@/lib/market-kind";
import { normalizeEventBoard } from "@/lib/odds-board";
import {
  expandedBoardMarkets,
  marketKeysForMarket,
  PROP_MARKET_LABEL,
} from "@/lib/odds-verify";
import { isDeferredProp, resolveOutcome } from "@/lib/results/match";
import {
  halfBox,
  periodScores,
  resolvePeriodThreeWay,
} from "@/lib/results/prop-resolve";
import { mapSummaryToBoxScore } from "@/lib/results/stats-provider";
import {
  BTTS_LABEL,
  BTTS_MARKET_KEY,
  DOUBLE_CHANCE_LABEL,
  DOUBLE_CHANCE_MARKET_KEY,
  DRAW_NO_BET_LABEL,
  DRAW_NO_BET_MARKET_KEY,
  FIRST_HALF_RESULT_LABEL,
  FIRST_HALF_RESULT_MARKET_KEY,
  isBttsMarket,
  isDoubleChanceMarket,
  isDrawNoBetMarket,
  isFirstHalfResultMarket,
  parseBttsSelection,
  parseDoubleChanceSelection,
} from "@/lib/soccer-markets";

describe("parseDoubleChanceSelection", () => {
  it("reads both shapes the provider writes", () => {
    assert.deepEqual(parseDoubleChanceSelection("Crystal Palace or Draw"), {
      kind: "team-or-draw",
      team: "Crystal Palace",
    });
    // Books also write the draw first.
    assert.deepEqual(parseDoubleChanceSelection("Draw or Manchester City"), {
      kind: "team-or-draw",
      team: "Manchester City",
    });
    assert.deepEqual(
      parseDoubleChanceSelection("Crystal Palace or Manchester City"),
      { kind: "either-team", teams: ["Crystal Palace", "Manchester City"] },
    );
  });

  it("returns null for anything else, so the pick defers instead of guessing", () => {
    assert.equal(parseDoubleChanceSelection("Crystal Palace"), null);
    assert.equal(parseDoubleChanceSelection("Draw or Draw"), null);
    assert.equal(parseDoubleChanceSelection("Palace or"), null);
    assert.equal(parseDoubleChanceSelection(""), null);
  });
});

describe("double chance registration", () => {
  it("is a game line, not a player prop", () => {
    assert.equal(isGameLineMarket(DOUBLE_CHANCE_LABEL), true);
    assert.equal(isDoubleChanceMarket(DOUBLE_CHANCE_LABEL), true);
    // Exact match only — nothing else may pass as this market.
    assert.equal(isDoubleChanceMarket("Double Chance 1st Half"), false);
    assert.equal(
      Object.values(PROP_MARKET_LABEL).includes(DOUBLE_CHANCE_LABEL),
      false,
    );
  });

  it("prices against its own key and has no alternate ladder", () => {
    assert.deepEqual(marketKeysForMarket(DOUBLE_CHANCE_LABEL), [
      DOUBLE_CHANCE_MARKET_KEY,
    ]);
  });

  it("rides soccer's per-event call with the other soccer extras", () => {
    assert.deepEqual(expandedBoardMarkets("SOCCER"), [
      DOUBLE_CHANCE_MARKET_KEY,
      BTTS_MARKET_KEY,
      DRAW_NO_BET_MARKET_KEY,
      FIRST_HALF_RESULT_MARKET_KEY,
      "totals_h1",
      "alternate_totals_h1",
    ]);
  });
});

describe("double chance on the board", () => {
  const event = {
    id: "evt",
    bookmakers: [
      {
        key: "draftkings",
        last_update: "2026-08-25T14:00:00Z",
        markets: [
          {
            key: DOUBLE_CHANCE_MARKET_KEY,
            outcomes: [
              { name: "Crystal Palace or Draw", price: 120 },
              { name: "Manchester City or Draw", price: -600 },
              { name: "Crystal Palace or Manchester City", price: -475 },
            ],
          },
        ],
      },
    ],
  };

  it("keeps all three combinations, with no line and the right market", () => {
    const selections = normalizeEventBoard(event, { sport: "SOCCER" });
    assert.equal(selections.length, 3);
    for (const selection of selections) {
      // The old fallthrough emitted an unlabelled Total with no line — a row
      // that renders nowhere and grades as a game total if it is ever logged.
      assert.equal(selection.market, DOUBLE_CHANCE_LABEL);
      assert.equal(selection.line, undefined);
      assert.equal(selection.selection, selection.side);
    }
    assert.deepEqual(
      selections.map((selection) => selection.selection).sort(),
      [
        "Crystal Palace or Draw",
        "Crystal Palace or Manchester City",
        "Manchester City or Draw",
      ],
    );
  });
});

describe("double chance grading", () => {
  const game = {
    sport: "SOCCER",
    home: "Crystal Palace",
    away: "Manchester City",
    homeScore: 1,
    awayScore: 1,
    completed: true,
    startsAt: new Date("2026-08-28T19:00:00Z"),
  };
  const play = (selection: string) => ({
    id: "p1",
    sport: "SOCCER",
    market: DOUBLE_CHANCE_LABEL,
    selection,
    oddsAmerican: 120,
    units: 1,
    homeTeam: "Crystal Palace",
    awayTeam: "Manchester City",
  });

  it("settles a draw as a WIN for either team-or-draw ticket", () => {
    assert.equal(resolveOutcome(play("Crystal Palace or Draw"), [game]), "WIN");
    assert.equal(
      resolveOutcome(play("Manchester City or Draw"), [game]),
      "WIN",
    );
  });

  it("settles a draw as a LOSS for the both-teams ticket", () => {
    assert.equal(
      resolveOutcome(play("Crystal Palace or Manchester City"), [game]),
      "LOSS",
    );
  });

  it("settles a decided match on the winner", () => {
    const homeWin = { ...game, homeScore: 2, awayScore: 1 };
    assert.equal(
      resolveOutcome(play("Crystal Palace or Draw"), [homeWin]),
      "WIN",
    );
    assert.equal(
      resolveOutcome(play("Manchester City or Draw"), [homeWin]),
      "LOSS",
    );
    assert.equal(
      resolveOutcome(play("Crystal Palace or Manchester City"), [homeWin]),
      "WIN",
    );
  });

  it("defers rather than guessing when the selection is not a known shape", () => {
    assert.equal(resolveOutcome(play("Palace DC"), [game]), null);
  });
});

describe("both teams to score", () => {
  it("reads the stored form and the bare provider outcome, nothing looser", () => {
    assert.equal(parseBttsSelection("BTTS Yes"), "Yes");
    assert.equal(parseBttsSelection("Both Teams To Score: No"), "No");
    assert.equal(parseBttsSelection("yes"), "Yes");
    assert.equal(parseBttsSelection("BTTS"), null);
    assert.equal(parseBttsSelection("Yes and Over 2.5"), null);
  });

  it("is a game line priced against its own key", () => {
    assert.equal(isGameLineMarket(BTTS_LABEL), true);
    assert.equal(isBttsMarket(BTTS_LABEL), true);
    assert.equal(isBttsMarket("Both Teams To Score 1st Half"), false);
    assert.deepEqual(marketKeysForMarket(BTTS_LABEL), [BTTS_MARKET_KEY]);
  });

  it("lands on the board as two lineless rows that name the market", () => {
    const selections = normalizeEventBoard(
      {
        id: "evt",
        bookmakers: [
          {
            key: "fanduel",
            last_update: "2026-10-23T14:00:00Z",
            markets: [
              {
                key: BTTS_MARKET_KEY,
                outcomes: [
                  { name: "Yes", price: -150 },
                  { name: "No", price: 120 },
                ],
              },
            ],
          },
        ],
      },
      { sport: "SOCCER" },
    );
    assert.deepEqual(
      selections
        .map((s) => [s.market, s.side, s.selection, s.line])
        .sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
      [
        [BTTS_LABEL, "No", "BTTS No", undefined],
        [BTTS_LABEL, "Yes", "BTTS Yes", undefined],
      ],
    );
  });

  const game = {
    sport: "SOCCER",
    home: "Arsenal",
    away: "Chelsea",
    homeScore: 2,
    awayScore: 1,
    completed: true,
    startsAt: new Date("2026-10-24T14:00:00Z"),
  };
  const play = (side: "Yes" | "No") => ({
    id: "p1",
    sport: "SOCCER",
    market: BTTS_LABEL,
    selection: `BTTS ${side}`,
    side,
    oddsAmerican: -150,
    units: 1,
    homeTeam: "Arsenal",
    awayTeam: "Chelsea",
  });

  it("settles on whether both sides scored", () => {
    assert.equal(resolveOutcome(play("Yes"), [game]), "WIN");
    assert.equal(resolveOutcome(play("No"), [game]), "LOSS");
    const cleanSheet = { ...game, awayScore: 0 };
    assert.equal(resolveOutcome(play("Yes"), [cleanSheet]), "LOSS");
    assert.equal(resolveOutcome(play("No"), [cleanSheet]), "WIN");
  });

  it("waits for manual grading when the match went to extra time", () => {
    const extraTime = {
      ...game,
      homePeriods: [0, 0, 1, 0],
      awayPeriods: [0, 0, 1, 0],
      homeScore: 1,
      awayScore: 1,
    };
    assert.equal(resolveOutcome(play("No"), [extraTime]), null);
  });
});

describe("draw no bet and 1st half registration", () => {
  it("are game lines, matched exactly", () => {
    assert.equal(isGameLineMarket(DRAW_NO_BET_LABEL), true);
    assert.equal(isGameLineMarket(FIRST_HALF_RESULT_LABEL), true);
    assert.equal(isGameLineMarket("1st Half Total"), true);
    assert.equal(isDrawNoBetMarket("Draw No Bet 1st Half"), false);
    assert.equal(isFirstHalfResultMarket("1st Half Moneyline"), false);
  });

  it("price against their own keys", () => {
    assert.deepEqual(marketKeysForMarket(DRAW_NO_BET_LABEL), [
      DRAW_NO_BET_MARKET_KEY,
    ]);
    assert.deepEqual(marketKeysForMarket(FIRST_HALF_RESULT_LABEL), [
      FIRST_HALF_RESULT_MARKET_KEY,
    ]);
    assert.deepEqual(marketKeysForMarket("1st Half Total"), [
      "totals_h1",
      "alternate_totals_h1",
    ]);
  });

  it("never settle a half on the full-match score", () => {
    const base = {
      id: "p",
      sport: "SOCCER",
      oddsAmerican: 100,
      units: 1,
    };
    assert.equal(
      isDeferredProp({
        ...base,
        market: FIRST_HALF_RESULT_LABEL,
        selection: "Draw (H1 Result)",
      }),
      true,
    );
    assert.equal(
      isDeferredProp({
        ...base,
        market: "1st Half Total",
        selection: "Over 1.5 (H1 Total)",
      }),
      true,
    );
  });
});

describe("draw no bet and 1st half on the board", () => {
  const event = {
    id: "evt",
    bookmakers: [
      {
        key: "draftkings",
        last_update: "2026-11-28T14:00:00Z",
        markets: [
          {
            key: DRAW_NO_BET_MARKET_KEY,
            outcomes: [
              { name: "Leeds United", price: -150 },
              { name: "Coventry City", price: 120 },
            ],
          },
          {
            key: FIRST_HALF_RESULT_MARKET_KEY,
            outcomes: [
              { name: "Leeds United", price: 140 },
              { name: "Draw", price: 105 },
              { name: "Coventry City", price: 330 },
            ],
          },
          {
            key: "totals_h1",
            outcomes: [
              { name: "Over", point: 1.5, price: 150 },
              { name: "Under", point: 1.5, price: -190 },
            ],
          },
        ],
      },
    ],
  };
  const selections = normalizeEventBoard(event, { sport: "SOCCER" });
  const byMarket = (market: string) =>
    selections.filter((selection) => selection.market === market);

  it("keeps both Draw No Bet sides under the provider's names", () => {
    const dnb = byMarket(DRAW_NO_BET_LABEL);
    assert.deepEqual(dnb.map((row) => row.side).sort(), [
      "Coventry City",
      "Leeds United",
    ]);
    assert.ok(dnb.every((row) => row.line === undefined));
    assert.ok(dnb.some((row) => row.selection === "Leeds United (DNB)"));
  });

  it("keeps all three half-time results, the Draw included", () => {
    const result = byMarket(FIRST_HALF_RESULT_LABEL);
    assert.deepEqual(result.map((row) => row.selection).sort(), [
      "Coventry City (H1 Result)",
      "Draw (H1 Result)",
      "Leeds United (H1 Result)",
    ]);
  });

  it("files first-half goal totals as half totals", () => {
    const totals = byMarket("1st Half Total");
    assert.deepEqual(totals.map((row) => row.selection).sort(), [
      "Over 1.5 (H1 Total)",
      "Under 1.5 (H1 Total)",
    ]);
  });
});

describe("draw no bet grading", () => {
  const game = {
    sport: "SOCCER",
    home: "Leeds United",
    away: "Coventry City",
    homeScore: 1,
    awayScore: 1,
    completed: true,
    startsAt: new Date("2026-11-28T15:00:00Z"),
  };
  const play = (side: string) => ({
    id: "p1",
    sport: "SOCCER",
    market: DRAW_NO_BET_LABEL,
    selection: `${side} (DNB)`,
    side,
    oddsAmerican: -150,
    units: 1,
    homeTeam: "Leeds United",
    awayTeam: "Coventry City",
  });

  it("pushes either side on a draw", () => {
    assert.equal(resolveOutcome(play("Leeds United"), [game]), "PUSH");
    assert.equal(resolveOutcome(play("Coventry City"), [game]), "PUSH");
  });

  it("settles a decided match on the winner", () => {
    const homeWin = { ...game, homeScore: 3, awayScore: 0 };
    assert.equal(resolveOutcome(play("Leeds United"), [homeWin]), "WIN");
    assert.equal(resolveOutcome(play("Coventry City"), [homeWin]), "LOSS");
  });

  it("waits for manual grading when the match went to extra time", () => {
    const extraTime = {
      ...game,
      homePeriods: [0, 1, 1, 0],
      awayPeriods: [1, 0, 0, 0],
      homeScore: 2,
      awayScore: 1,
    };
    assert.equal(resolveOutcome(play("Leeds United"), [extraTime]), null);
  });
});

describe("1st half result grading", () => {
  // ESPN's soccer summary: one line-score entry per half, as displayValue.
  const summary = (home: string[], away: string[]) => ({
    header: {
      competitions: [
        {
          competitors: [
            {
              homeAway: "home",
              linescores: home.map((displayValue) => ({ displayValue })),
            },
            {
              homeAway: "away",
              linescores: away.map((displayValue) => ({ displayValue })),
            },
          ],
        },
      ],
    },
  });
  const firstHalf = (home: string[], away: string[]) => {
    const box = mapSummaryToBoxScore(summary(home, away));
    assert.ok(box);
    const half = halfBox(box, "SOCCER", false);
    assert.ok(half);
    return half;
  };

  it("reads only the first half from ESPN's per-half line-scores", () => {
    // Leeds 3-0 Coventry, 2-0 at the break.
    assert.deepEqual(periodScores(firstHalf(["2", "1"], ["0", "0"]), 1), {
      home: 2,
      away: 0,
    });
  });

  it("settles a level half-time as the Draw, never a push", () => {
    const level = firstHalf(["0", "2"], ["0", "1"]);
    assert.equal(resolvePeriodThreeWay(level, 1, null), "WIN");
    assert.equal(resolvePeriodThreeWay(level, 1, true), "LOSS");
    assert.equal(resolvePeriodThreeWay(level, 1, false), "LOSS");
  });

  it("settles a decided half on the half-time leader", () => {
    const homeAhead = firstHalf(["1", "0"], ["0", "2"]);
    assert.equal(resolvePeriodThreeWay(homeAhead, 1, true), "WIN");
    assert.equal(resolvePeriodThreeWay(homeAhead, 1, false), "LOSS");
    assert.equal(resolvePeriodThreeWay(homeAhead, 1, null), "LOSS");
  });

  it("defers when the half has not been reported", () => {
    const box = mapSummaryToBoxScore(summary(["-"], ["-"]));
    assert.equal(box, null);
  });
});
