import assert from "node:assert/strict";
import test from "node:test";

import { espnMmaTotalRoundsRows } from "@/lib/espn-mma-odds";
import { TOTAL_ROUNDS_LABEL } from "@/lib/mma-round-markets";
import { mapEspnScoreboard } from "@/lib/results/espn-scoreboard-map";
import { resolveOutcome, type GradablePlay } from "@/lib/results/match";
import {
  elapsedFightSeconds,
  parseFinishClock,
  parseFinishRound,
  resolveDistance,
  resolveReachRound,
  resolveRoundBetting,
  resolveTotalRounds,
  wentTheDistance,
} from "@/lib/results/mma-round-result";
import type { SettledGame } from "@/lib/results/settled-game";

test("the finish clock is elapsed time into the round", () => {
  assert.equal(parseFinishClock("3:23"), 203);
  assert.equal(parseFinishClock("5:00"), 300);
  assert.equal(parseFinishClock("6:00"), null);
  assert.equal(parseFinishClock(""), null);

  assert.equal(parseFinishRound(3), 3);
  assert.equal(parseFinishRound(0), null);
  assert.equal(parseFinishRound(6), null);
  assert.equal(parseFinishRound("2"), null);

  assert.equal(elapsedFightSeconds({ round: 3, elapsedSeconds: 300 }), 900);
  assert.equal(elapsedFightSeconds({ round: 2, elapsedSeconds: 44 }), 344);
});

test("distance is the method, never the clock", () => {
  assert.equal(wentTheDistance("points"), true);
  // A draw reached the judges; they just did not separate the fighters.
  assert.equal(wentTheDistance("draw"), true);
  assert.equal(wentTheDistance("koTkoDq"), false);
  assert.equal(wentTheDistance("submission"), false);
  assert.equal(wentTheDistance("noContest"), null);

  assert.equal(resolveDistance("points", "Yes"), "WIN");
  assert.equal(resolveDistance("points", "No"), "LOSS");
  // Stopped at 4:59 of the final round: the clock all but ran out, but the
  // judges never scored it, so the distance ticket loses.
  assert.equal(resolveDistance("koTkoDq", "Yes"), "LOSS");
});

test("total rounds settles on the 2:30 mark, the way a book does", () => {
  // 2.5 rounds = 12:30 elapsed.
  assert.equal(
    resolveTotalRounds({ round: 3, elapsedSeconds: 151 }, "Over", 2.5),
    "WIN",
  );
  assert.equal(
    resolveTotalRounds({ round: 3, elapsedSeconds: 149 }, "Over", 2.5),
    "LOSS",
  );
  assert.equal(
    resolveTotalRounds({ round: 3, elapsedSeconds: 149 }, "Under", 2.5),
    "WIN",
  );
  // A whole-round line landing exactly on the horn pushes.
  assert.equal(
    resolveTotalRounds({ round: 1, elapsedSeconds: 300 }, "Over", 1),
    "PUSH",
  );
});

test("reach round asks whether the round started", () => {
  // The horn sounded on round 1; round 2 never began.
  const endedRound1 = { round: 1, elapsedSeconds: 300 };
  assert.equal(resolveReachRound(endedRound1, 2, "Yes"), "LOSS");
  assert.equal(resolveReachRound(endedRound1, 2, "No"), "WIN");

  const endedRound2 = { round: 2, elapsedSeconds: 1 };
  assert.equal(resolveReachRound(endedRound2, 2, "Yes"), "WIN");
  assert.equal(resolveReachRound(endedRound2, 3, "Yes"), "LOSS");
  assert.equal(resolveReachRound(endedRound2, 1, "Yes"), null);
});

test("round betting needs the right fighter AND a finish in that round", () => {
  const rd2 = { round: 2, elapsedSeconds: 44 };
  assert.equal(resolveRoundBetting("koTkoDq", rd2, true, 2), "WIN");
  assert.equal(resolveRoundBetting("koTkoDq", rd2, true, 1), "LOSS");
  assert.equal(resolveRoundBetting("koTkoDq", rd2, false, 2), "LOSS");

  // A decision loses every round-betting ticket, including the one on the
  // fighter who actually won — that bet is priced separately.
  const rd3 = { round: 3, elapsedSeconds: 300 };
  assert.equal(resolveRoundBetting("points", rd3, true, 3), "LOSS");
  assert.equal(resolveRoundBetting("draw", rd3, false, 3), "LOSS");
  assert.equal(resolveRoundBetting("noContest", rd2, true, 2), null);
});

test("the ESPN scoreboard yields the finish round and clock", () => {
  // Trimmed from the live UFC 334 card: a submission at 3:23 of round 1.
  const games = mapEspnScoreboard("MMA", {
    events: [
      {
        id: "600061400",
        date: "2026-11-14T22:00Z",
        competitions: [
          {
            id: "401922645",
            date: "2026-11-14T22:00Z",
            status: {
              type: { completed: true, name: "STATUS_FINAL" },
              period: 1,
              displayClock: "3:23",
            },
            mmaFinish: "submission",
            competitors: [
              {
                order: 1,
                winner: true,
                athlete: { displayName: "Macy Chiasson" },
              },
              {
                order: 2,
                winner: false,
                athlete: { displayName: "Melissa Mesquita" },
              },
            ],
          },
        ],
      },
    ],
  });

  assert.equal(games.length, 1);
  assert.equal(games[0]!.mmaFinishRound, 1);
  assert.equal(games[0]!.mmaFinishClockSeconds, 203);
});

test("the bout-status values win over the scoreboard's display string", () => {
  // The grader sets these from ESPN's per-bout status, which reports the clock
  // in seconds outright.
  const games = mapEspnScoreboard("MMA", {
    events: [
      {
        id: "1",
        competitions: [
          {
            id: "1",
            status: {
              type: { completed: true, name: "STATUS_FINAL" },
              period: 1,
              displayClock: "3:23",
            },
            mmaFinish: "koTkoDq",
            mmaFinishRound: 2,
            mmaFinishClockSeconds: 44,
            competitors: [
              { order: 1, winner: true, athlete: { displayName: "A Fighter" } },
              {
                order: 2,
                winner: false,
                athlete: { displayName: "B Fighter" },
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(games[0]!.mmaFinishRound, 2);
  assert.equal(games[0]!.mmaFinishClockSeconds, 44);
});

test("a non-MMA scoreboard carries no finish time", () => {
  const games = mapEspnScoreboard("MLB", {
    events: [
      {
        id: "1",
        competitions: [
          {
            id: "1",
            status: { type: { completed: true, name: "STATUS_FINAL" } },
            competitors: [
              {
                homeAway: "home",
                score: "5",
                team: { displayName: "Yankees" },
              },
              {
                homeAway: "away",
                score: "3",
                team: { displayName: "Red Sox" },
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(games[0]!.mmaFinishRound, undefined);
});

test("DraftKings' total-rounds line comes off the bout odds already fetched", () => {
  // The exact shape ESPN returns alongside the victory-method prices SCL
  // already reads — same response, no extra request, no Odds API credit.
  const rows = espnMmaTotalRoundsRows({
    provider: { id: "100" },
    overUnder: 2.5,
    overOdds: -120,
    underOdds: -110,
  });

  assert.equal(rows.length, 2);
  const over = rows.find((row) => row.side === "Over")!;
  assert.equal(over.market, TOTAL_ROUNDS_LABEL);
  assert.equal(over.selection, "Over 2.5");
  assert.equal(over.line, 2.5);
  assert.equal(over.oddsAmerican, -120);
  assert.equal(over.book, "draftkings");

  // Another provider's block is not DraftKings' price.
  assert.deepEqual(
    espnMmaTotalRoundsRows({ provider: { id: "58" }, overUnder: 2.5 }),
    [],
  );
  // No line, or a price that is not a real American number, yields nothing.
  assert.deepEqual(espnMmaTotalRoundsRows({ provider: { id: "100" } }), []);
  assert.deepEqual(
    espnMmaTotalRoundsRows({
      provider: { id: "100" },
      overUnder: 2.5,
      overOdds: 0,
      underOdds: 0,
    }),
    [],
  );
});

// ── end to end through the grader ────────────────────────────────────────────

const bout = (over: Partial<SettledGame> = {}): SettledGame[] => [
  {
    sport: "MMA",
    home: "Ciryl Gane",
    away: "Wyatt Hokit",
    homeScore: 1,
    awayScore: 0,
    completed: true,
    eventId: "espn:401933604",
    startsAt: new Date("2026-11-14T22:00:00Z"),
    ...over,
  },
];

const play = (over: Partial<GradablePlay>): GradablePlay => ({
  id: "x",
  sport: "MMA",
  market: "Total Rounds",
  selection: "Over 2.5",
  oddsAmerican: -120,
  units: 1,
  eventId: "espn:401933604",
  eventLabel: "Wyatt Hokit @ Ciryl Gane",
  eventStartsAt: new Date("2026-11-14T22:00:00Z"),
  ...over,
});

const decision = {
  mmaFinish: "points" as const,
  mmaFinishRound: 3,
  mmaFinishClockSeconds: 300,
};
const koRound2 = {
  mmaFinish: "koTkoDq" as const,
  mmaFinishRound: 2,
  mmaFinishClockSeconds: 44,
};

test("total rounds is not graded against the 1-0 bout score", () => {
  // Before the rounds branch: "Total Rounds" contains "total", so the
  // game-total resolver compared the line to homeScore + awayScore = 1. Every
  // Over lost and every Under won, on every card, for free.
  const over = play({ selection: "Over 2.5" });
  const under = play({ selection: "Under 2.5" });

  assert.equal(resolveOutcome(over, bout(decision)), "WIN");
  assert.equal(resolveOutcome(under, bout(decision)), "LOSS");
  assert.equal(resolveOutcome(over, bout(koRound2)), "LOSS");
  assert.equal(resolveOutcome(under, bout(koRound2)), "WIN");
});

test("round betting is not graded as a moneyline", () => {
  const ganeRound2 = play({
    market: "Round Betting",
    selection: "Ciryl Gane Round 2",
  });
  assert.equal(resolveOutcome(ganeRound2, bout(koRound2)), "WIN");
  // The moneyline branch would have paid this out on a decision.
  assert.equal(resolveOutcome(ganeRound2, bout(decision)), "LOSS");

  const loser = play({
    market: "Round Betting",
    selection: "Wyatt Hokit Round 2",
  });
  assert.equal(resolveOutcome(loser, bout(koRound2)), "LOSS");
});

test("distance and reach-round settle off the finish", () => {
  const distanceYes = play({
    market: "Fight To Go The Distance",
    selection: "Yes",
  });
  assert.equal(resolveOutcome(distanceYes, bout(decision)), "WIN");
  assert.equal(resolveOutcome(distanceYes, bout(koRound2)), "LOSS");

  assert.equal(
    resolveOutcome(
      play({ market: "Fight To Reach Round 2", selection: "Yes" }),
      bout(koRound2),
    ),
    "WIN",
  );
  assert.equal(
    resolveOutcome(
      play({ market: "Fight To Reach Round 3", selection: "Yes" }),
      bout(koRound2),
    ),
    "LOSS",
  );
});

test("a no-contest voids every rounds market", () => {
  assert.equal(
    resolveOutcome(play({}), bout({ ...koRound2, mmaFinish: "noContest" })),
    "VOID",
  );
});

test("no finish time defers instead of guessing", () => {
  // Promotions the free UFC feed does not cover (PFL, Bellator) arrive with a
  // winner and nothing else. Each market stays PENDING for the manual queue.
  for (const [market, selection] of [
    ["Total Rounds", "Over 2.5"],
    ["Round Betting", "Ciryl Gane Round 2"],
    ["Fight To Reach Round 2", "Yes"],
  ] as const) {
    assert.equal(
      resolveOutcome(play({ market, selection }), bout({})),
      null,
      `${market} settled with no finish`,
    );
  }
});

test("free-text selections defer rather than being guessed at", () => {
  assert.equal(
    resolveOutcome(play({ selection: "rounds over" }), bout(decision)),
    null,
  );
  assert.equal(
    resolveOutcome(
      play({ market: "Round Betting", selection: "Jon Jones Round 2" }),
      bout(koRound2),
    ),
    null,
  );
});

test("the finish time is read off the other copy when the merge did not collapse", () => {
  // The Odds API copy carries the hash a play is bound to and no finish; the
  // ESPN copy carries the finish and a different id.
  const pool: SettledGame[] = [
    {
      sport: "MMA",
      home: "Ciryl Gane",
      away: "Wyatt Hokit",
      homeScore: 1,
      awayScore: 0,
      completed: true,
      eventId: "a".repeat(32),
      startsAt: new Date("2026-11-14T22:00:00Z"),
    },
    {
      sport: "MMA",
      home: "Ciryl Gane",
      away: "Wyatt Hokit",
      homeScore: 1,
      awayScore: 0,
      completed: true,
      eventId: "espn:401933604",
      startsAt: new Date("2026-11-14T23:40:00Z"),
      ...koRound2,
    },
  ];
  assert.equal(
    resolveOutcome(
      play({ selection: "Under 2.5", eventId: "a".repeat(32) }),
      pool,
    ),
    "WIN",
  );
});
