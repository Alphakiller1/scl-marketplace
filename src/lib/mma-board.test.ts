import assert from "node:assert/strict";
import test from "node:test";

import { TOTAL_ROUNDS_LABEL } from "@/lib/mma-markets";
import { normalizeEventBoard, normalizeUpcomingEvent } from "@/lib/odds-board";
import { defaultExpandedBoardMarkets } from "@/lib/odds-verify";
import type { RawEventOdds } from "@/lib/odds-verify";
import { resolveOutcome, type GradablePlay } from "@/lib/results/match";
import type { SettledGame } from "@/lib/results/settled-game";

/**
 * The provider's `totals` market does not mean the same thing in every sport.
 * For MMA it is TOTAL ROUNDS, and SCL has been requesting it in the featured
 * bundle all along — it just arrived labelled "Total" and was stored as a game
 * total, which a bout (scored 1-0 off a winner flag) can never settle.
 */

const bookmakers = [
  {
    key: "draftkings",
    markets: [
      {
        key: "totals",
        outcomes: [
          { name: "Over", price: 265, point: 1.5 },
          { name: "Under", price: -145, point: 1.5 },
        ],
      },
      {
        key: "h2h",
        outcomes: [
          { name: "Ciryl Gane", price: -150 },
          { name: "Wyatt Hokit", price: 130 },
        ],
      },
    ],
  },
];

test("an MMA totals line is the rounds market on the shared slate", () => {
  const slate = normalizeUpcomingEvent("MMA", {
    id: "m1",
    commence_time: "2026-11-14T22:00:00Z",
    home_team: "Ciryl Gane",
    away_team: "Wyatt Hokit",
    bookmakers,
  });

  const over = slate.selections.find((s) => s.side === "Over");
  assert.ok(over, "no rounds line on the slate");
  assert.equal(over.market, TOTAL_ROUNDS_LABEL);
  assert.equal(over.line, 1.5);
  assert.equal(over.selection, "Over 1.5");
  // The moneyline is untouched.
  assert.ok(
    slate.selections.some(
      (s) => s.market === "Moneyline" && s.side === "Ciryl Gane",
    ),
  );
});

test("the same payload in another sport is still a game total", () => {
  const slate = normalizeUpcomingEvent("MLB", {
    id: "b1",
    commence_time: "2026-08-25T22:40:00Z",
    home_team: "Miami Marlins",
    away_team: "Boston Red Sox",
    bookmakers,
  });
  assert.equal(
    slate.selections.find((s) => s.side === "Over")?.market,
    "Total",
  );
});

test("the per-event board labels MMA rounds the same way", () => {
  const event: RawEventOdds = { id: "m1", bookmakers };
  const board = normalizeEventBoard(event, { sport: "MMA" });
  assert.equal(
    board.find((s) => s.side === "Over")?.market,
    TOTAL_ROUNDS_LABEL,
  );

  const mlb = normalizeEventBoard(event, { sport: "MLB" });
  assert.equal(mlb.find((s) => s.side === "Over")?.market, "Total");
});

test("MMA asks the per-event endpoint for the alternate rounds ladder", () => {
  // The featured bundle carries ONE line, which is why cappers only ever saw a
  // single number. The rungs live on the per-event call.
  const markets = defaultExpandedBoardMarkets("MMA");
  assert.ok(markets.includes("alternate_totals"), "no alt rounds ladder");
  // No fight spread exists to ask for, and the undocumented fight props are
  // deliberately not billed for until the catalog proves a book prices them.
  assert.ok(!markets.includes("alternate_spreads"));
  assert.ok(!markets.includes("method_of_victory"));
});

test("a populated rounds line grades off the fight, not the 1-0 bout score", () => {
  const slate = normalizeUpcomingEvent("MMA", {
    id: "m1",
    commence_time: "2026-11-14T22:00:00Z",
    home_team: "Ciryl Gane",
    away_team: "Wyatt Hokit",
    bookmakers,
  });
  const over = slate.selections.find((s) => s.side === "Over")!;

  // Exactly what the board would store when a capper taps that line.
  const logged: GradablePlay = {
    id: "p1",
    sport: "MMA",
    market: over.market,
    selection: over.selection,
    oddsAmerican: over.oddsAmerican,
    units: 1,
    side: over.side,
    line: over.line,
    eventId: "espn:401933604",
    eventStartsAt: new Date("2026-11-14T22:00:00Z"),
  };

  const koRound2: SettledGame[] = [
    {
      sport: "MMA",
      home: "Ciryl Gane",
      away: "Wyatt Hokit",
      homeScore: 1,
      awayScore: 0,
      completed: true,
      eventId: "espn:401933604",
      startsAt: new Date("2026-11-14T22:00:00Z"),
      fight: { method: "KO/TKO", round: 2, elapsedSeconds: 44 },
    },
  ];

  // 5:44 elapsed clears the 7:30 mark? No — it does not, so Over 1.5 loses.
  assert.equal(resolveOutcome(logged, koRound2), "LOSS");

  // Before the fix this read `homeScore + awayScore` = 1 and returned LOSS for
  // the same reason it returned LOSS for every Over ever logged. Prove the new
  // path actually reads the fight: a round-3 finish clears 7:30 and wins.
  const koRound3: SettledGame[] = [
    {
      ...koRound2[0]!,
      fight: { method: "KO/TKO", round: 3, elapsedSeconds: 10 },
    },
  ];
  assert.equal(resolveOutcome(logged, koRound3), "WIN");
});
