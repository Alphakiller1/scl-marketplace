import type { MmaFinish } from "@/lib/mma-winning-method";
import {
  MAX_FIGHT_ROUNDS,
  ROUND_SECONDS,
  type OverUnder,
  type YesNo,
} from "@/lib/mma-round-markets";

/**
 * When a bout ended: the round, and the seconds elapsed into it.
 *
 * Kept apart from `mmaFinish`, which says HOW it ended and is already carried
 * on a settled bout. These two numbers are the part nothing was keeping, and
 * they are what every rounds market settles from.
 *
 * Pure — no network, no server-only, unit-testable.
 */
export type MmaFinishTime = {
  /** 1-indexed round the bout ended in. */
  round: number;
  /** Seconds ELAPSED into that round at the finish (a full round is 300). */
  elapsedSeconds: number;
};

/** What a rounds market can settle to. PENDING and VOID are the grader's. */
export type SettledOutcome = "WIN" | "LOSS" | "PUSH";

/** `3:23` / `0:44` → seconds. Null on anything else. */
export function parseFinishClock(displayClock: string): number | null {
  const m = displayClock.trim().match(/^(\d+):([0-5]\d)$/);
  if (!m) return null;
  const seconds = Number(m[1]) * 60 + Number(m[2]);
  return seconds <= ROUND_SECONDS ? seconds : null;
}

/** A round number only when it could be a real one. */
export function parseFinishRound(round: unknown): number | null {
  return typeof round === "number" &&
    Number.isInteger(round) &&
    round >= 1 &&
    round <= MAX_FIGHT_ROUNDS
    ? round
    : null;
}

/** Total bout time at the finish, in seconds. */
export function elapsedFightSeconds(time: MmaFinishTime): number {
  return (time.round - 1) * ROUND_SECONDS + time.elapsedSeconds;
}

/**
 * Did the bout reach the judges?
 *
 * The method, not the clock. A bout stopped at 4:59 of the final round did not
 * go the distance even though the clock all but ran out, and a book settles it
 * that way. Reading the distance off elapsed time would pay the wrong side on
 * exactly the fights people bet this market for.
 *
 * A DRAW went the distance: the judges scored it, they just did not separate
 * the fighters. A no-contest did not, but it also voids the bout upstream.
 */
export function wentTheDistance(finish: MmaFinish): boolean | null {
  if (finish === "points" || finish === "draw") return true;
  if (finish === "koTkoDq" || finish === "submission") return false;
  return null;
}

const yesNo = (pick: YesNo, happened: boolean): SettledOutcome =>
  (pick === "Yes") === happened ? "WIN" : "LOSS";

export function resolveDistance(
  finish: MmaFinish,
  pick: YesNo,
): SettledOutcome | null {
  const distance = wentTheDistance(finish);
  if (distance == null) return null;
  return yesNo(pick, distance);
}

/**
 * Total rounds over/under.
 *
 * The book rule is time, not rounds completed: a 2.5 line settles at the 2:30
 * mark of round 3, so the threshold is `line x 300` seconds. Exact equality
 * pushes — impossible on a half-round line, possible on a whole one.
 */
export function resolveTotalRounds(
  time: MmaFinishTime,
  side: OverUnder,
  line: number,
): SettledOutcome | null {
  if (!Number.isFinite(line) || line <= 0 || line > MAX_FIGHT_ROUNDS) {
    return null;
  }
  const elapsed = elapsedFightSeconds(time);
  const threshold = line * ROUND_SECONDS;
  if (elapsed === threshold) return "PUSH";
  return (side === "Over") === elapsed > threshold ? "WIN" : "LOSS";
}

/**
 * Did the bout reach round N?
 *
 * The round has to START. A finish at the very end of round 1 — or a corner
 * retirement between rounds, which the feed also stamps as round 1 — did not
 * reach round 2, so the test is the round it ended in, never the clock.
 */
export function resolveReachRound(
  time: MmaFinishTime,
  round: number,
  pick: YesNo,
): SettledOutcome | null {
  if (!Number.isInteger(round) || round < 2 || round > MAX_FIGHT_ROUNDS) {
    return null;
  }
  return yesNo(pick, time.round >= round);
}

/**
 * Fighter to win in a named round.
 *
 * A decision is a LOSS for every round-betting ticket even when the fighter
 * won: the bet is on a FINISH in that round, and books price "by decision"
 * separately — here, as the Winning Method market.
 */
export function resolveRoundBetting(
  finish: MmaFinish,
  time: MmaFinishTime,
  pickedFighterWon: boolean,
  round: number,
): SettledOutcome | null {
  if (!Number.isInteger(round) || round < 1 || round > MAX_FIGHT_ROUNDS) {
    return null;
  }
  if (finish === "noContest") return null;
  if (finish === "points" || finish === "draw") return "LOSS";
  return pickedFighterWon && time.round === round ? "WIN" : "LOSS";
}
