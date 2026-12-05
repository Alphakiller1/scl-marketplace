import {
  type FightMethod,
  type OverUnder,
  type YesNo,
  MAX_FIGHT_ROUNDS,
  ROUND_SECONDS,
} from "@/lib/mma-markets";

/**
 * How a fight actually ended, read off the free UFC scoreboard.
 *
 * Every fight market settles from these three facts and nothing else, so the
 * resolvers below never touch a score. A fight's "score" is the winner flag
 * rendered as 1-0, which is meaningful for a moneyline and meaningless for
 * everything else.
 *
 * Pure — no network, no server-only, unit-testable.
 */
/**
 * What a fight market can settle to.
 *
 * Narrower than Prisma's `Outcome` on purpose: PENDING and VOID are states the
 * grader decides (no result yet, fixture cancelled), never conclusions a
 * resolver may reach from a finish. `null` is this module's "defer".
 */
export type SettledOutcome = "WIN" | "LOSS" | "PUSH";

export type FightOutcome = {
  /**
   * Normalised method, or null when the feed said something we do not model.
   *
   * null is load-bearing: a disqualification, a no-contest or a doctor stoppage
   * the feed labels its own way must NOT be guessed into KO/TKO. Every resolver
   * that needs the method defers on null.
   */
  method: FightMethod | null;
  /** 1-indexed round the fight ended in. */
  round: number;
  /** Seconds ELAPSED into that round at the finish (a full round is 300). */
  elapsedSeconds: number;
  /** Rounds the bout was scheduled for, when the feed states it. */
  scheduledRounds?: number;
};

/**
 * ESPN's label for the method, as it appears in the competition's play-by-play
 * details: `Unofficial Winner Decision`, `Unofficial Winner Submission`,
 * `Unofficial Winner Kotko`.
 *
 * "Kotko" is not a typo on our side — it is how the feed spells KO/TKO, and it
 * is the single most common finish. Across every 2026 UFC card the feed used
 * exactly three labels (235 Decision, 231 Kotko, 91 Submission) and no fourth,
 * so anything else is genuinely unmodelled rather than merely unseen.
 */
const WINNER_DETAIL = /unofficial\s+winner\s+(.+)$/i;

export function parseFightMethod(detailText: string): FightMethod | null {
  const m = detailText.match(WINNER_DETAIL);
  const raw = (m ? m[1]! : detailText).trim().toLowerCase();
  if (/^ko\s*\/?\s*tko$|^kotko$|^ko$|^tko$|^knockout$/.test(raw)) {
    return "KO/TKO";
  }
  if (/^submission$/.test(raw)) return "Submission";
  if (/^decision$/.test(raw)) return "Decision";
  return null;
}

/** `3:23` / `0:44` → seconds. Returns null on anything else. */
export function parseClockSeconds(displayClock: string): number | null {
  const m = displayClock.trim().match(/^(\d+):([0-5]\d)$/);
  if (!m) return null;
  const seconds = Number(m[1]) * 60 + Number(m[2]);
  return seconds <= ROUND_SECONDS ? seconds : null;
}

/** Total fight time at the finish, in seconds. */
export function elapsedFightSeconds(fight: FightOutcome): number {
  return (fight.round - 1) * ROUND_SECONDS + fight.elapsedSeconds;
}

/**
 * Did the fight go to the judges?
 *
 * The method, not the clock. A fight stopped at 4:59 of the final round did not
 * go the distance even though the clock all but ran out, and a book settles it
 * that way. Reading the distance off the elapsed time would pay the wrong side
 * on exactly the fights people bet this market for.
 */
export function wentTheDistance(fight: FightOutcome): boolean | null {
  if (fight.method == null) return null;
  return fight.method === "Decision";
}

const yesNo = (pick: YesNo, happened: boolean): SettledOutcome =>
  (pick === "Yes") === happened ? "WIN" : "LOSS";

export function resolveDistance(
  fight: FightOutcome,
  pick: YesNo,
): SettledOutcome | null {
  const distance = wentTheDistance(fight);
  if (distance == null) return null;
  return yesNo(pick, distance);
}

/**
 * Total rounds over/under.
 *
 * The book rule is time, not rounds completed: a 2.5 line is settled at the
 * 2:30 mark of round 3, so the threshold is simply `line x 300` seconds. Exact
 * equality pushes, which a half-round line makes impossible and a whole-round
 * line does not.
 */
export function resolveTotalRounds(
  fight: FightOutcome,
  side: OverUnder,
  line: number,
): SettledOutcome | null {
  if (!Number.isFinite(line) || line <= 0 || line > MAX_FIGHT_ROUNDS) {
    return null;
  }
  const elapsed = elapsedFightSeconds(fight);
  const threshold = line * ROUND_SECONDS;
  if (elapsed === threshold) return "PUSH";
  const wentOver = elapsed > threshold;
  return (side === "Over") === wentOver ? "WIN" : "LOSS";
}

/**
 * Did the fight reach round N?
 *
 * The round has to START. A finish at the very end of round 1 — or a corner
 * retirement between rounds, which the feed also stamps as round 1 — did not
 * reach round 2, so the test is the round the fight ended in, never the clock.
 */
export function resolveReachRound(
  fight: FightOutcome,
  round: number,
  pick: YesNo,
): SettledOutcome | null {
  if (!Number.isInteger(round) || round < 2 || round > MAX_FIGHT_ROUNDS) {
    return null;
  }
  return yesNo(pick, fight.round >= round);
}

/**
 * Fighter to win in a named round.
 *
 * A decision is a LOSS for every round-betting ticket even when the fighter
 * won: the bet is on a finish in that round, and books price "by decision"
 * separately. Settling a decision as a round-3 win would pay a bet nobody made.
 */
export function resolveRoundBetting(
  fight: FightOutcome,
  pickedFighterWon: boolean,
  round: number,
): SettledOutcome | null {
  if (fight.method == null) return null;
  if (!Number.isInteger(round) || round < 1 || round > MAX_FIGHT_ROUNDS) {
    return null;
  }
  if (fight.method === "Decision") return "LOSS";
  const hit = pickedFighterWon && fight.round === round;
  return hit ? "WIN" : "LOSS";
}

/**
 * Method of victory, for a named fighter or for either of them.
 *
 * `pickedFighterWon` is null for an "either fighter" ticket, where who won is
 * not part of the bet.
 */
export function resolveMethod(
  fight: FightOutcome,
  pickedFighterWon: boolean | null,
  method: FightMethod,
): SettledOutcome | null {
  if (fight.method == null) return null;
  const methodHit = fight.method === method;
  if (pickedFighterWon === null) return methodHit ? "WIN" : "LOSS";
  return methodHit && pickedFighterWon ? "WIN" : "LOSS";
}
