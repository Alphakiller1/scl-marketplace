import assert from "node:assert/strict";
import test from "node:test";

import { mapEspnScoreboard } from "@/lib/results/espn-scoreboard-map";
import {
  type FightOutcome,
  elapsedFightSeconds,
  parseClockSeconds,
  parseFightMethod,
  resolveDistance,
  resolveMethod,
  resolveReachRound,
  resolveRoundBetting,
  resolveTotalRounds,
  wentTheDistance,
} from "@/lib/results/mma-fight-result";

const fight = (over: Partial<FightOutcome> = {}): FightOutcome => ({
  method: "KO/TKO",
  round: 1,
  elapsedSeconds: 203,
  ...over,
});

test("ESPN method labels normalise, including its KO/TKO spelling", () => {
  assert.equal(parseFightMethod("Unofficial Winner Kotko"), "KO/TKO");
  assert.equal(parseFightMethod("Unofficial Winner Submission"), "Submission");
  assert.equal(parseFightMethod("Unofficial Winner Decision"), "Decision");
  // Unmodelled finishes stay null so the method markets defer rather than
  // being guessed into KO/TKO.
  assert.equal(parseFightMethod("Unofficial Winner Disqualification"), null);
  assert.equal(parseFightMethod("Round End"), null);
});

test("the finish clock is elapsed time into the round", () => {
  assert.equal(parseClockSeconds("3:23"), 203);
  assert.equal(parseClockSeconds("5:00"), 300);
  assert.equal(parseClockSeconds("0:44"), 44);
  assert.equal(parseClockSeconds("6:00"), null);
  assert.equal(parseClockSeconds(""), null);

  // A decision is stamped at the full final round.
  assert.equal(
    elapsedFightSeconds(
      fight({ method: "Decision", round: 3, elapsedSeconds: 300 }),
    ),
    900,
  );
  assert.equal(
    elapsedFightSeconds(fight({ round: 2, elapsedSeconds: 44 })),
    344,
  );
});

test("distance is the method, never the clock", () => {
  const decision = fight({ method: "Decision", round: 3, elapsedSeconds: 300 });
  assert.equal(wentTheDistance(decision), true);
  assert.equal(resolveDistance(decision, "Yes"), "WIN");
  assert.equal(resolveDistance(decision, "No"), "LOSS");

  // Stopped at 4:59 of the final round: the clock all but ran out, but the
  // judges never scored it, so the distance ticket loses.
  const lateStoppage = fight({ round: 3, elapsedSeconds: 299 });
  assert.equal(resolveDistance(lateStoppage, "Yes"), "LOSS");
  assert.equal(resolveDistance(lateStoppage, "No"), "WIN");

  assert.equal(resolveDistance(fight({ method: null }), "Yes"), null);
});

test("total rounds settles on the 2:30 mark, the way a book does", () => {
  // 2.5 rounds = 12:30 elapsed.
  const justOver = fight({ round: 3, elapsedSeconds: 151 });
  assert.equal(resolveTotalRounds(justOver, "Over", 2.5), "WIN");
  assert.equal(resolveTotalRounds(justOver, "Under", 2.5), "LOSS");

  const justUnder = fight({ round: 3, elapsedSeconds: 149 });
  assert.equal(resolveTotalRounds(justUnder, "Over", 2.5), "LOSS");
  assert.equal(resolveTotalRounds(justUnder, "Under", 2.5), "WIN");

  // A whole-round line landing exactly on the horn pushes.
  const onTheHorn = fight({ round: 1, elapsedSeconds: 300 });
  assert.equal(resolveTotalRounds(onTheHorn, "Over", 1), "PUSH");

  // A decision in a three-rounder is 15:00, over every line a book posts.
  const decision = fight({ method: "Decision", round: 3, elapsedSeconds: 300 });
  assert.equal(resolveTotalRounds(decision, "Over", 2.5), "WIN");
  assert.equal(resolveTotalRounds(decision, "Over", 1.5), "WIN");

  // A method we could not read does not stop a rounds line settling: the round
  // and the clock are still real.
  assert.equal(
    resolveTotalRounds(
      fight({ method: null, round: 2, elapsedSeconds: 10 }),
      "Under",
      2.5,
    ),
    "WIN",
  );
});

test("reach round asks whether the round started", () => {
  const endedRound1 = fight({ round: 1, elapsedSeconds: 300 });
  // The horn sounded on round 1; round 2 never began.
  assert.equal(resolveReachRound(endedRound1, 2, "Yes"), "LOSS");
  assert.equal(resolveReachRound(endedRound1, 2, "No"), "WIN");

  const endedRound2 = fight({ round: 2, elapsedSeconds: 1 });
  assert.equal(resolveReachRound(endedRound2, 2, "Yes"), "WIN");
  assert.equal(resolveReachRound(endedRound2, 3, "Yes"), "LOSS");

  assert.equal(resolveReachRound(endedRound2, 1, "Yes"), null);
});

test("round betting needs the right fighter AND a finish in that round", () => {
  const koRound2 = fight({ round: 2, elapsedSeconds: 44 });
  assert.equal(resolveRoundBetting(koRound2, true, 2), "WIN");
  assert.equal(resolveRoundBetting(koRound2, true, 1), "LOSS");
  assert.equal(resolveRoundBetting(koRound2, false, 2), "LOSS");

  // A decision is a loss for every round-betting ticket, including the one on
  // the fighter who actually won — that bet is priced separately.
  const decision = fight({ method: "Decision", round: 3, elapsedSeconds: 300 });
  assert.equal(resolveRoundBetting(decision, true, 3), "LOSS");

  assert.equal(resolveRoundBetting(fight({ method: null }), true, 1), null);
});

test("method of victory, for a named fighter and for either of them", () => {
  const sub = fight({ method: "Submission", round: 1, elapsedSeconds: 203 });

  assert.equal(resolveMethod(sub, true, "Submission"), "WIN");
  // Right method, wrong fighter.
  assert.equal(resolveMethod(sub, false, "Submission"), "LOSS");
  // Right fighter, wrong method — this is the pay-out the moneyline branch
  // would have got wrong.
  assert.equal(resolveMethod(sub, true, "KO/TKO"), "LOSS");

  // Either-fighter: who won is not part of the bet.
  assert.equal(resolveMethod(sub, null, "Submission"), "WIN");
  assert.equal(resolveMethod(sub, null, "KO/TKO"), "LOSS");

  assert.equal(resolveMethod(fight({ method: null }), true, "KO/TKO"), null);
});

test("the ESPN scoreboard shape yields a fight outcome", () => {
  // Trimmed from the live UFC 334 card: Chiasson submitted Mesquita at 3:23
  // of round 1.
  const games = mapEspnScoreboard("MMA", {
    events: [
      {
        id: "600062700",
        date: "2026-11-14T22:00Z",
        competitions: [
          {
            id: "401933601",
            date: "2026-11-14T22:00Z",
            status: {
              type: { completed: true, name: "STATUS_FINAL" },
              period: 1,
              displayClock: "3:23",
            },
            format: { regulation: { periods: 3 } },
            details: [
              { type: { text: "Results" } },
              { type: { text: "Unofficial Winner Submission" } },
              { type: { text: "Fight Over" } },
            ],
            competitors: [
              {
                order: 1,
                winner: true,
                athlete: { displayName: "Melissa Mesquita" },
              },
              {
                order: 2,
                winner: false,
                athlete: { displayName: "Macy Chiasson" },
              },
            ],
          },
        ],
      },
    ],
  });

  assert.equal(games.length, 1);
  assert.deepEqual(games[0]!.fight, {
    method: "Submission",
    round: 1,
    elapsedSeconds: 203,
    scheduledRounds: 3,
  });
});

test("a non-MMA scoreboard carries no fight outcome", () => {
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
  assert.equal(games[0]!.fight, undefined);
});
