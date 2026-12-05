/**
 * MMA fight markets beyond the surface three — distance, total rounds, reach
 * round N, round betting, and method of victory.
 *
 * One source of truth shared by the board (what a capper can log), verification
 * (which Odds API key prices it) and grading (how it settles). They MUST agree,
 * because every market here is a trap for the generic resolvers downstream:
 *
 * - "Total Rounds" contains the word "total", so the full-game total branch
 *   reads it and settles an over/under on ROUNDS against the two fighters'
 *   scores. A fight scores 1-0 off the winner flag, so "Over 2.5 rounds" is
 *   compared to 1 and loses EVERY time, and every "Under" wins for free.
 * - "Round Betting" and method selections name a fighter, so the moneyline
 *   branch reads them as a straight pick: a capper who took "Gane by KO" and
 *   watched Gane win a decision would be graded a WINNER.
 *
 * Both failures write a wrong W/L onto a public verified record, which is the
 * failure the team-total, period and double-chance registries exist to prevent.
 *
 * Pure — no network, no server-only, unit-testable.
 */

/** Stored `market` labels. Display may abbreviate; storage never does. */
export const DISTANCE_LABEL = "Fight To Go The Distance";
export const TOTAL_ROUNDS_LABEL = "Total Rounds";
export const ROUND_BETTING_LABEL = "Round Betting";
export const METHOD_LABEL = "Method Of Victory";

/** `Fight To Reach Round 2`, `Fight To Reach Round 3`, ... */
export const REACH_ROUND_LABEL_PREFIX = "Fight To Reach Round";

/**
 * Rounds a fight can be scheduled for. Three for a normal bout, five for a main
 * event or title fight — there is no four-round format, but a fight CAN be
 * stopped in what ESPN stamps as round 4 of a five-rounder.
 */
export const MAX_FIGHT_ROUNDS = 5;

/** Seconds in a championship round. Every total-rounds line is read against it. */
export const ROUND_SECONDS = 300;

/**
 * Odds API market keys.
 *
 * NONE of these are documented for `mma_mixed_martial_arts` today: the provider
 * publishes fight winner (`h2h`) and spotty round totals and nothing else. They
 * are registered anyway so that verification and the board agree the day a
 * covered book starts pricing them — and, more importantly, so that a market
 * entered by any other route (admin, manual population, a legacy import) grades
 * correctly instead of falling through. Grading ships before population; see
 * `AGENTS.md`, "Never write a market to the odds cache that the deployed build
 * cannot grade."
 */
export const MMA_MARKET_KEYS = {
  distance: "fight_to_go_the_distance",
  totalRounds: "totals_rounds",
  alternateTotalRounds: "alternate_totals_rounds",
  roundBetting: "round_betting",
  method: "method_of_victory",
} as const;

export const TOTAL_ROUNDS_MARKET_KEYS = [
  MMA_MARKET_KEYS.totalRounds,
  MMA_MARKET_KEYS.alternateTotalRounds,
] as const;

const lower = (value: string) => value.trim().toLowerCase();

/** Exact match, not a substring — nothing else may pass as this market. */
export function isDistanceMarket(market: string): boolean {
  return lower(market) === lower(DISTANCE_LABEL);
}

export function isTotalRoundsMarket(market: string): boolean {
  return lower(market) === lower(TOTAL_ROUNDS_LABEL);
}

export function isRoundBettingMarket(market: string): boolean {
  return lower(market) === lower(ROUND_BETTING_LABEL);
}

export function isMethodMarket(market: string): boolean {
  return lower(market) === lower(METHOD_LABEL);
}

/** The stored label for "does the fight reach round N". */
export function reachRoundLabel(round: number): string {
  return `${REACH_ROUND_LABEL_PREFIX} ${round}`;
}

/**
 * The round a reach-round label names, or null when it is not one.
 *
 * Round 1 is excluded deliberately: every fight that starts reaches round 1, so
 * a book does not price it and a label claiming to is not a market we wrote.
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

/** Every fight market this registry owns. */
export function isMmaFightMarket(market: string): boolean {
  return (
    isDistanceMarket(market) ||
    isTotalRoundsMarket(market) ||
    isRoundBettingMarket(market) ||
    isMethodMarket(market) ||
    parseReachRoundMarket(market) !== null
  );
}

/** Every label the board, the classifier and verification must know about. */
export function allMmaFightMarketLabels(): string[] {
  const reach: string[] = [];
  for (let round = 2; round <= MAX_FIGHT_ROUNDS; round++) {
    reach.push(reachRoundLabel(round));
  }
  return [
    DISTANCE_LABEL,
    TOTAL_ROUNDS_LABEL,
    ROUND_BETTING_LABEL,
    METHOD_LABEL,
    ...reach,
  ];
}

/** The Odds API keys that price a given fight market, or null when it is not one. */
export function mmaMarketKeysForLabel(market: string): string[] | null {
  if (isDistanceMarket(market)) return [MMA_MARKET_KEYS.distance];
  if (isTotalRoundsMarket(market)) return [...TOTAL_ROUNDS_MARKET_KEYS];
  if (isRoundBettingMarket(market)) return [MMA_MARKET_KEYS.roundBetting];
  if (isMethodMarket(market)) return [MMA_MARKET_KEYS.method];
  // Every reach-round line is quoted inside the one market the provider would
  // publish; the round lives in the outcome, not in a key per round.
  if (parseReachRoundMarket(market) !== null) {
    return [MMA_MARKET_KEYS.distance];
  }
  return null;
}

// ── selections ───────────────────────────────────────────────────────────────

export type YesNo = "Yes" | "No";

/**
 * A Yes/No outcome, for the distance and reach-round markets.
 *
 * Strict on purpose. The board writes a bare "Yes" or "No"; anything wordier is
 * free text whose meaning we would be guessing at, and a guess here inverts the
 * bet. "No" on "goes the distance" is the favourite side in most fights, so a
 * misread is not a rare edge case.
 */
export function parseYesNoSelection(selection: string): YesNo | null {
  const s = lower(selection).replace(/[.!]+$/, "");
  if (s === "yes" || s === "y") return "Yes";
  if (s === "no" || s === "n") return "No";
  return null;
}

export type OverUnder = "Over" | "Under";

/** `Over 2.5` / `Under 1.5` — the rounds line, in rounds, not seconds. */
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

/** How a fight ended, in the three shapes the result feed can tell apart. */
export type FightMethod = "KO/TKO" | "Submission" | "Decision";

export type MethodSelection = {
  /** null means "either fighter" — the method is the whole bet. */
  fighter: string | null;
  method: FightMethod;
};

/**
 * `Ciryl Gane by KO/TKO`, `Either Fighter by Submission`.
 *
 * A book writes the KO side as "KO/TKO or DQ". A disqualification is graded
 * into that side by the book, but the result feed has no DQ label at all, so a
 * DQ finish reads as an unknown method and the play defers — see
 * `mma-fight-result.ts`. Accepting the wording here and refusing to settle it
 * blind is the honest split.
 */
export function parseMethodSelection(
  selection: string,
): MethodSelection | null {
  const raw = selection.trim();
  const m = raw.match(/^(.*?)\s*\bby\b\s*(.+)$/i);
  if (!m) return null;

  const who = m[1]!.trim();
  const methodText = lower(m[2]!).replace(/[.]+$/, "");

  let method: FightMethod | null = null;
  if (/^(ko|tko|ko\/tko)(\s*(or|\/)\s*(tko|ko|dq))*$/.test(methodText)) {
    method = "KO/TKO";
  } else if (/^(submission|sub|tap ?out)$/.test(methodText)) {
    method = "Submission";
  } else if (/^(decision|dec|points|judges'? ?decision)$/.test(methodText)) {
    method = "Decision";
  }
  if (!method) return null;

  const isEither = /^(either|either fighter|any|any fighter|fight)$/.test(
    lower(who),
  );
  if (isEither) return { fighter: null, method };
  if (!who) return null;
  return { fighter: who, method };
}
