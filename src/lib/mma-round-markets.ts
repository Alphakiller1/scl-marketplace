/**
 * MMA markets settled from WHEN a bout ended: total rounds, go the distance,
 * reach round N, and round betting.
 *
 * Deliberately NOT the method. `mma-winning-method.ts` owns that — its
 * "Winning Method" market, its `MMA_METHOD_LABELS`, and the `mmaFinish` a
 * settled bout carries. Everything here reads that finish rather than
 * re-deriving it, so there is one answer to "how did this fight end".
 *
 * What these markets need and the Winning Method does not is the ROUND and the
 * CLOCK at the finish. Both already arrive on the ESPN payloads the grader
 * reads, and neither was being kept.
 *
 * Every market here is a trap for the generic resolvers downstream:
 *
 * - "Total Rounds" contains the word "total", so the full-game total branch
 *   reads it and settles an over/under on ROUNDS against the two fighters'
 *   scores. A bout scores 1-0 off the winner flag, so "Over 2.5" is compared
 *   to 1 and loses EVERY time while every "Under" wins for free.
 * - "Round Betting" names a fighter, so the moneyline branch reads it as a
 *   straight pick and pays out a round-2 ticket on a decision.
 *
 * Pure — no network, no server-only, unit-testable.
 */

/** Stored `market` labels. Display may abbreviate; storage never does. */
export const TOTAL_ROUNDS_LABEL = "Total Rounds";
export const DISTANCE_LABEL = "Fight To Go The Distance";
export const ROUND_BETTING_LABEL = "Round Betting";

/** `Fight To Reach Round 2`, `Fight To Reach Round 3`, ... */
export const REACH_ROUND_LABEL_PREFIX = "Fight To Reach Round";

/**
 * A championship bout is five rounds; everything else is three. No bout is
 * scheduled for four, but one CAN be stopped in round 4 of a five-rounder.
 */
export const MAX_FIGHT_ROUNDS = 5;

/** Seconds in a round. Every total-rounds line is read against it. */
export const ROUND_SECONDS = 300;

const lower = (value: string) => value.trim().toLowerCase();

/** Exact match, not a substring — nothing else may pass as this market. */
export function isTotalRoundsMarket(market: string): boolean {
  return lower(market) === lower(TOTAL_ROUNDS_LABEL);
}

export function isDistanceMarket(market: string): boolean {
  return lower(market) === lower(DISTANCE_LABEL);
}

export function isRoundBettingMarket(market: string): boolean {
  return lower(market) === lower(ROUND_BETTING_LABEL);
}

export function reachRoundLabel(round: number): string {
  return `${REACH_ROUND_LABEL_PREFIX} ${round}`;
}

/**
 * The round a reach-round label names, or null when it is not one.
 *
 * Round 1 is excluded deliberately: every bout that starts reaches round 1, so
 * no book prices it and a label claiming to is not one we wrote.
 */
export function parseReachRoundMarket(market: string): number | null {
  const m = lower(market).match(/^fight to reach round\s+(\d+)$/);
  if (!m) return null;
  const round = Number(m[1]);
  if (!Number.isInteger(round) || round < 2 || round > MAX_FIGHT_ROUNDS) {
    return null;
  }
  return round;
}

/** Every market this registry owns. */
export function isMmaRoundMarket(market: string): boolean {
  return (
    isTotalRoundsMarket(market) ||
    isDistanceMarket(market) ||
    isRoundBettingMarket(market) ||
    parseReachRoundMarket(market) !== null
  );
}

/** Every label the board, the classifier and verification must know about. */
export function allMmaRoundMarketLabels(): string[] {
  const reach: string[] = [];
  for (let round = 2; round <= MAX_FIGHT_ROUNDS; round++) {
    reach.push(reachRoundLabel(round));
  }
  return [TOTAL_ROUNDS_LABEL, DISTANCE_LABEL, ROUND_BETTING_LABEL, ...reach];
}

// ── selections ───────────────────────────────────────────────────────────────

export type YesNo = "Yes" | "No";

/**
 * A Yes/No outcome, for the distance and reach-round markets.
 *
 * Strict on purpose. The board writes a bare "Yes" or "No"; anything wordier is
 * free text whose meaning we would be guessing at, and a guess here inverts the
 * bet — "No" is the favourite side on the distance market in most bouts.
 */
export function parseYesNoSelection(selection: string): YesNo | null {
  const s = lower(selection).replace(/[.!]+$/, "");
  if (s === "yes" || s === "y") return "Yes";
  if (s === "no" || s === "n") return "No";
  return null;
}

export type OverUnder = "Over" | "Under";

/** `Over 2.5` / `Under 1.5` — the line in ROUNDS, not seconds. */
export function parseTotalRoundsSelection(
  selection: string,
): { side: OverUnder; line: number } | null {
  const m = lower(selection).match(
    /^(over|under|o|u)\s*(\d+(?:\.\d+)?)\s*(?:rounds?)?$/,
  );
  if (!m) return null;
  const line = Number(m[2]);
  if (!Number.isFinite(line) || line <= 0 || line > MAX_FIGHT_ROUNDS) {
    return null;
  }
  return { side: m[1]!.startsWith("o") ? "Over" : "Under", line };
}

/** `Israel Adesanya Round 2` — a fighter and the round they finish it in. */
export function parseRoundBettingSelection(
  selection: string,
): { fighter: string; round: number } | null {
  const m = selection.trim().match(/^(.+?)\s+round\s+(\d+)$/i);
  if (!m) return null;
  const fighter = m[1]!.trim();
  const round = Number(m[2]);
  if (!fighter) return null;
  if (!Number.isInteger(round) || round < 1 || round > MAX_FIGHT_ROUNDS) {
    return null;
  }
  return { fighter, round };
}
