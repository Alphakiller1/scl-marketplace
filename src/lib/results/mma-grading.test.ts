import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveOutcome, type GradablePlay } from "@/lib/results/match";
import type { FightOutcome } from "@/lib/results/mma-fight-result";
import type { SettledGame } from "@/lib/results/settled-game";

/**
 * End-to-end cover for MMA fight markets through `resolveOutcome`, including
 * the fall-through these markets existed to stop.
 *
 * A bout has no score. The feed reports a winner flag, which the mapper renders
 * as 1-0, so every market that is not a moneyline was being settled against the
 * number 1 or against the fighter's name.
 */

/** Gane beat Hokit; the bout is scored 1-0 off the winner flag. */
const bout = (fight?: FightOutcome): SettledGame[] => [
  {
    sport: "MMA",
    home: "Ciryl Gane",
    away: "Wyatt Hokit",
    homeScore: 1,
    awayScore: 0,
    completed: true,
    eventId: "espn:401933604",
    startsAt: new Date("2026-11-14T22:00:00Z"),
    ...(fight ? { fight } : {}),
  },
];

const play = (over: Partial<GradablePlay>): GradablePlay => ({
  id: "x",
  sport: "MMA",
  market: "Moneyline",
  selection: "Ciryl Gane",
  oddsAmerican: -150,
  units: 1,
  eventId: "espn:401933604",
  eventLabel: "Wyatt Hokit @ Ciryl Gane",
  eventStartsAt: new Date("2026-11-14T22:00:00Z"),
  ...over,
});

const decision: FightOutcome = {
  method: "Decision",
  round: 3,
  elapsedSeconds: 300,
  scheduledRounds: 3,
};

const koRound2: FightOutcome = {
  method: "KO/TKO",
  round: 2,
  elapsedSeconds: 44,
  scheduledRounds: 3,
};

test("a moneyline still settles off the winner flag", () => {
  assert.equal(
    resolveOutcome(play({ selection: "Ciryl Gane" }), bout(decision)),
    "WIN",
  );
  assert.equal(
    resolveOutcome(play({ selection: "Wyatt Hokit" }), bout(decision)),
    "LOSS",
  );
});

test("total rounds is not graded against the 1-0 bout score", () => {
  // Before the fight branch: "Total Rounds" contains "total", so the game-total
  // resolver compared the rounds line to homeScore + awayScore = 1. Every Over
  // lost and every Under won, on every card, for free.
  const over = play({ market: "Total Rounds", selection: "Over 2.5" });
  const under = play({ market: "Total Rounds", selection: "Under 2.5" });

  // A decision in a three-rounder is 15:00 — comfortably over 12:30.
  assert.equal(resolveOutcome(over, bout(decision)), "WIN");
  assert.equal(resolveOutcome(under, bout(decision)), "LOSS");

  // A round-2 knockout at 5:44 is under it.
  assert.equal(resolveOutcome(over, bout(koRound2)), "LOSS");
  assert.equal(resolveOutcome(under, bout(koRound2)), "WIN");
});

test("method of victory is not graded as a moneyline", () => {
  // Before the fight branch: the selection names Gane, so the moneyline branch
  // read it as a straight Gane pick and paid out a KO ticket on a decision.
  const byKo = play({
    market: "Method Of Victory",
    selection: "Ciryl Gane by KO/TKO",
  });
  assert.equal(resolveOutcome(byKo, bout(decision)), "LOSS");
  assert.equal(resolveOutcome(byKo, bout(koRound2)), "WIN");

  const bySub = play({
    market: "Method Of Victory",
    selection: "Ciryl Gane by Submission",
  });
  assert.equal(resolveOutcome(bySub, bout(koRound2)), "LOSS");

  // The loser's ticket never wins, whatever the method.
  const loserByKo = play({
    market: "Method Of Victory",
    selection: "Wyatt Hokit by KO/TKO",
  });
  assert.equal(resolveOutcome(loserByKo, bout(koRound2)), "LOSS");

  // Either-fighter: the method is the whole bet.
  const eitherByKo = play({
    market: "Method Of Victory",
    selection: "Either Fighter by KO/TKO",
  });
  assert.equal(resolveOutcome(eitherByKo, bout(koRound2)), "WIN");
  assert.equal(resolveOutcome(eitherByKo, bout(decision)), "LOSS");
});

test("round betting needs the fighter and the round", () => {
  const ganeRound2 = play({
    market: "Round Betting",
    selection: "Ciryl Gane Round 2",
  });
  assert.equal(resolveOutcome(ganeRound2, bout(koRound2)), "WIN");
  assert.equal(resolveOutcome(ganeRound2, bout(decision)), "LOSS");

  const ganeRound1 = play({
    market: "Round Betting",
    selection: "Ciryl Gane Round 1",
  });
  assert.equal(resolveOutcome(ganeRound1, bout(koRound2)), "LOSS");
});

test("distance and reach-round settle off the method and the round", () => {
  const distanceYes = play({
    market: "Fight To Go The Distance",
    selection: "Yes",
  });
  assert.equal(resolveOutcome(distanceYes, bout(decision)), "WIN");
  assert.equal(resolveOutcome(distanceYes, bout(koRound2)), "LOSS");

  const reach2 = play({
    market: "Fight To Reach Round 2",
    selection: "Yes",
  });
  assert.equal(resolveOutcome(reach2, bout(koRound2)), "WIN");

  const reach3 = play({
    market: "Fight To Reach Round 3",
    selection: "Yes",
  });
  assert.equal(resolveOutcome(reach3, bout(koRound2)), "LOSS");
  assert.equal(resolveOutcome(reach3, bout(decision)), "WIN");
});

test("no fight detail defers every fight market instead of guessing", () => {
  // PFL and Bellator are on the board but not on the free UFC scoreboard, so
  // their bouts arrive with a winner and nothing else. Each market must stay
  // PENDING for the manual queue rather than fall through.
  for (const market of [
    "Total Rounds",
    "Method Of Victory",
    "Round Betting",
    "Fight To Go The Distance",
    "Fight To Reach Round 2",
  ]) {
    const selection =
      market === "Total Rounds"
        ? "Over 2.5"
        : market === "Method Of Victory"
          ? "Ciryl Gane by KO/TKO"
          : market === "Round Betting"
            ? "Ciryl Gane Round 2"
            : "Yes";
    assert.equal(
      resolveOutcome(play({ market, selection }), bout()),
      null,
      `${market} settled with no fight detail`,
    );
  }
});

test("free-text selections defer rather than being guessed at", () => {
  assert.equal(
    resolveOutcome(
      play({ market: "Total Rounds", selection: "rounds over" }),
      bout(decision),
    ),
    null,
  );
  assert.equal(
    resolveOutcome(
      play({
        market: "Method Of Victory",
        selection: "Gane by ground and pound",
      }),
      bout(decision),
    ),
    null,
  );
  // A fighter who is not on this card cannot be resolved to a side.
  assert.equal(
    resolveOutcome(
      play({
        market: "Method Of Victory",
        selection: "Jon Jones by KO/TKO",
      }),
      bout(koRound2),
    ),
    null,
  );
});

test("a voided bout voids every fight market", () => {
  const voided: SettledGame[] = [
    { ...bout(decision)[0]!, voided: true, homeScore: 0, awayScore: 0 },
  ];
  assert.equal(
    resolveOutcome(
      play({ market: "Total Rounds", selection: "Over 2.5" }),
      voided,
    ),
    "VOID",
  );
});

test("fight detail is read off the other copy when the merge did not collapse", () => {
  // The Odds API copy carries the hash a play is bound to and no fight detail;
  // the ESPN copy carries the detail and a different id. A card the two feeds
  // time differently leaves both in the pool.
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
      fight: koRound2,
    },
  ];
  const bound = play({
    market: "Total Rounds",
    selection: "Under 2.5",
    eventId: "a".repeat(32),
  });
  assert.equal(resolveOutcome(bound, pool), "WIN");
});
