import type { Outcome } from "@prisma/client";

/**
 * Pure resolver for period-total markets (First-Five / first-N innings) — the
 * subset of `isDeferredProp` plays that can be settled from a box score's
 * period line-scores alone, with NO fragile player-name matching. Player props
 * still return null here (they need stable player IDs / a dedicated stats feed —
 * see docs/GRADING_PROPS_STATS_FEED_SPEC.md) and therefore keep deferring to the
 * manual backup, so this is strictly additive: an unconfident parse returns null
 * and behaviour is unchanged.
 *
 * No DB, no server-only — unit-testable.
 */

/** Per-period scores (index 0 = 1st inning/quarter), plus the players block for future prop support. */
export type BoxScore = {
  homePeriods: number[];
  awayPeriods: number[];
};

type OverUnder = "over" | "under";

/**
 * Parse a First-Five / first-N-innings total selection into { periods, side, line }.
 * Returns null when it is not confidently a period total (→ defer, never guess).
 * Examples: "PHI/PIT u4.5 First Five", "First 5 Innings Over 4.5", "F5 Under 5".
 */
export function parsePeriodTotal(
  selection: string,
): { periods: number; side: OverUnder; line: number } | null {
  const s = selection.toLowerCase();

  const firstN = s.match(/first[\s-]?(\d+)\s*innings?/);
  const periods = /first[\s-]?five|\bf5\b/.test(s)
    ? 5
    : firstN
      ? Number(firstN[1])
      : null;
  if (periods == null || periods < 1 || periods > 9) return null;

  // side + line: "o4.5" / "u 4.5" / "over 4.5" / "under 4.5"
  const m = s.match(/\b(o|u|over|under)\s*(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const side: OverUnder = /^o/.test(m[1]) ? "over" : "under";
  const line = Number(m[2]);
  if (!Number.isFinite(line)) return null;

  return { periods, side, line };
}

/** Runs each side scored across the first `periods` periods, or null if not covered yet. */
export function periodScores(
  box: BoxScore,
  periods: number,
): { home: number; away: number } | null {
  if (box.homePeriods.length < periods || box.awayPeriods.length < periods) {
    return null;
  }
  const sumFirst = (arr: number[]) => {
    let total = 0;
    for (let i = 0; i < periods; i++) {
      const v = arr[i];
      if (!Number.isFinite(v)) return null;
      total += v;
    }
    return total;
  };
  const home = sumFirst(box.homePeriods);
  const away = sumFirst(box.awayPeriods);
  if (home == null || away == null) return null;
  return { home, away };
}

/**
 * First-N-innings moneyline.
 *
 * `pickedHome` is null when the capper took an explicit Draw selection. A tie
 * with a TEAM selected pushes: SCL requests the two-way
 * `h2h_1st_N_innings` market, while The Odds API exposes three-way innings
 * results under separate `h2h_3_way_1st_N_innings` keys SCL does not request.
 */
export function resolvePeriodMoneyline(
  box: BoxScore,
  periods: number,
  pickedHome: boolean | null,
): Outcome | null {
  const scores = periodScores(box, periods);
  if (!scores) return null;
  const tied = scores.home === scores.away;
  if (pickedHome === null) return tied ? "WIN" : "LOSS";
  if (tied) return "PUSH";
  return pickedHome === scores.home > scores.away ? "WIN" : "LOSS";
}

/**
 * A three-way segment result (soccer's 1st Half Result).
 *
 * Unlike {@link resolvePeriodMoneyline}, a level segment is not a push: Draw is
 * one of the three outcomes, so it WINS for a Draw pick and LOSES for a team.
 */
export function resolvePeriodThreeWay(
  box: BoxScore,
  periods: number,
  pickedHome: boolean | null,
): Outcome | null {
  const scores = periodScores(box, periods);
  if (!scores) return null;
  const tied = scores.home === scores.away;
  if (pickedHome === null) return tied ? "WIN" : "LOSS";
  if (tied) return "LOSS";
  return pickedHome === scores.home > scores.away ? "WIN" : "LOSS";
}

/** First-N-innings spread/run line. `line` is the handicap on the picked side. */
export function resolvePeriodSpread(
  box: BoxScore,
  periods: number,
  pickedHome: boolean,
  line: number,
): Outcome | null {
  const scores = periodScores(box, periods);
  if (!scores) return null;
  const picked = pickedHome ? scores.home : scores.away;
  const other = pickedHome ? scores.away : scores.home;
  const margin = picked + line - other;
  if (margin === 0) return "PUSH";
  return margin > 0 ? "WIN" : "LOSS";
}

/** Over/Under settlement: exact line → PUSH. */
export function overUnderOutcome(
  actual: number,
  line: number,
  side: OverUnder,
): Outcome {
  if (actual === line) return "PUSH";
  const wentOver = actual > line;
  return (side === "over" ? wentOver : !wentOver) ? "WIN" : "LOSS";
}

/**
 * Resolve a period-total play from the box score. Returns null (→ defer) when the
 * selection isn't a confident period total or the line-scores don't cover the
 * needed periods yet, so it never settles on incomplete data.
 */
export function resolvePeriodTotal(
  selection: string,
  box: BoxScore,
): Outcome | null {
  const parsed = parsePeriodTotal(selection);
  if (!parsed) return null;

  const { periods, side, line } = parsed;
  const scores = periodScores(box, periods);
  if (!scores) return null;

  return overUnderOutcome(scores.home + scores.away, line, side);
}

const ONE_PERIOD_HALF_SPORTS = new Set(["NCAAB", "SOCCER"]);

/**
 * One half of a game's line-scores, or null when it cannot be read.
 *
 * The 2nd half runs to the END of the game, overtime included — the US book
 * rule for football and basketball. Cutting it at the 4th quarter graded GB @
 * NYJ (2026-09-14, OT 3-0) as a 10-10 second half: a Packers 2H moneyline
 * PUSHed instead of winning, and every 2H total came in three points short.
 * College basketball plays two halves, not four quarters, so its first half is
 * ONE period; slicing two there graded a "1st Half" bet on the whole game.
 * Soccer is the same: ESPN writes one line-score entry per half.
 */
export function halfBox(
  box: BoxScore,
  sport: string,
  secondHalf: boolean,
): BoxScore | null {
  const perHalf = ONE_PERIOD_HALF_SPORTS.has(sport.trim().toUpperCase())
    ? 1
    : 2;
  const cut = (periods: number[]) =>
    secondHalf ? periods.slice(perHalf) : periods.slice(0, perHalf);
  const home = cut(box.homePeriods);
  const away = cut(box.awayPeriods);
  if (home.length < perHalf || away.length !== home.length) return null;
  return { homePeriods: home, awayPeriods: away };
}
