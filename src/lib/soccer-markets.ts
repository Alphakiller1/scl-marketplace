/**
 * Soccer markets beyond the surface three — Double Chance, Both Teams To
 * Score, Draw No Bet, the 1st Half Result (1X2) and 1st Half goal totals.
 *
 * One source of truth shared by the board (what a capper can log), verification
 * (which Odds API key prices it) and grading (how it settles). They MUST agree,
 * and this market is a sharper trap than most: the provider names its outcomes
 * "Crystal Palace or Draw" / "Crystal Palace or Manchester City", which the
 * moneyline resolver happily reads as a team pick. A draw would then settle a
 * winning "Palace or Draw" ticket as a LOSS — a wrong result written onto a
 * public record, which is exactly the failure the team-total and period-market
 * registries exist to prevent.
 *
 * Pure — no network, no server-only, unit-testable.
 */

/** Odds API market key. There is no alternate ladder — the three outcomes are it. */
export const DOUBLE_CHANCE_MARKET_KEY = "double_chance";

/** Stored `market` label. Display may abbreviate; storage never does. */
export const DOUBLE_CHANCE_LABEL = "Double Chance";

/** Exact match, not a substring — nothing else may pass as this market. */
export function isDoubleChanceMarket(market: string): boolean {
  return market.trim().toLowerCase() === DOUBLE_CHANCE_LABEL.toLowerCase();
}

export type DoubleChanceSelection =
  | { kind: "team-or-draw"; team: string }
  | { kind: "either-team"; teams: [string, string] };

/**
 * Read a Double Chance outcome name apart.
 *
 * Deliberately strict: it accepts only the two shapes the provider writes,
 * `"<team> or Draw"` and `"<team> or <team>"`. Anything else returns null and
 * the pick stays deferred, because guessing which combination a loose string
 * names is how a wrong result gets written.
 */
export function parseDoubleChanceSelection(
  selection: string,
): DoubleChanceSelection | null {
  const parts = selection.split(/\s+or\s+/i).map((part) => part.trim());
  if (parts.length !== 2 || parts.some((part) => part.length === 0)) {
    return null;
  }
  const [first, second] = parts as [string, string];
  const firstIsDraw = first.toLowerCase() === "draw";
  const secondIsDraw = second.toLowerCase() === "draw";
  // "Draw or Draw" is not a market; two draws means the string was not one of
  // the provider's shapes at all.
  if (firstIsDraw && secondIsDraw) return null;
  if (secondIsDraw) return { kind: "team-or-draw", team: first };
  if (firstIsDraw) return { kind: "team-or-draw", team: second };
  return { kind: "either-team", teams: [first, second] };
}

/**
 * Both Teams To Score. Two outcomes, "Yes" and "No", no line.
 *
 * The provider's outcome names carry no hint of the market, so the stored
 * selection says it outright: a record row reading just "Yes" means nothing to
 * anyone who only sees the selection.
 */
export const BTTS_MARKET_KEY = "btts";

export const BTTS_LABEL = "Both Teams To Score";

export function isBttsMarket(market: string): boolean {
  return market.trim().toLowerCase() === BTTS_LABEL.toLowerCase();
}

export type BttsSide = "Yes" | "No";

/** Canonical selection text the board stores, e.g. "BTTS Yes". */
export function bttsSelectionText(side: BttsSide): string {
  return `BTTS ${side}`;
}

/**
 * Which side a Both Teams To Score pick took, or null when it is not one of
 * the two the board writes. Accepts the stored "BTTS Yes" form and the bare
 * provider outcome; anything looser stays deferred.
 */
export function parseBttsSelection(selection: string): BttsSide | null {
  const match = /^(?:(?:btts|both teams to score)[:\s-]*)?(yes|no)$/i.exec(
    selection.trim(),
  );
  if (!match) return null;
  return match[1]!.toLowerCase() === "yes" ? "Yes" : "No";
}

/**
 * Draw No Bet: the match winner with the draw refunded. Outcomes are the two
 * club names, so — like Double Chance — it MUST settle on its own branch: the
 * soccer moneyline resolver grades a drawn match as a LOSS on a team pick, and
 * here the draw is a PUSH.
 */
export const DRAW_NO_BET_MARKET_KEY = "draw_no_bet";

/** Stored `market` label. */
export const DRAW_NO_BET_LABEL = "Draw No Bet";

/** Exact match — "Draw No Bet 1st Half" is a different bet. */
export function isDrawNoBetMarket(market: string): boolean {
  return market.trim().toLowerCase() === DRAW_NO_BET_LABEL.toLowerCase();
}

/**
 * 1st Half Result: the three-way (home / draw / away) result at half-time.
 *
 * The three-way key, not `h2h_h1`. SCL's period moneyline PUSHes a team pick on
 * a tied segment, which is right for a two-way market and wrong here: a level
 * half-time is the Draw outcome, so the team pick LOSES. Hence its own label,
 * which the period parser still reads as a half (it never settles on the final
 * score) but which grading routes to the three-way resolver.
 */
export const FIRST_HALF_RESULT_MARKET_KEY = "h2h_3_way_h1";

/** Stored `market` label. */
export const FIRST_HALF_RESULT_LABEL = "1st Half Result";

/** Exact match — "1st Half Moneyline" is the two-way market. */
export function isFirstHalfResultMarket(market: string): boolean {
  return market.trim().toLowerCase() === FIRST_HALF_RESULT_LABEL.toLowerCase();
}

/**
 * 1st Half goal totals. These reuse the shared half-market registry, so the
 * stored label is "1st Half Total" and they grade off ESPN's per-half line
 * scores exactly like a football or basketball half total.
 */
export const FIRST_HALF_TOTAL_MARKET_KEYS = [
  "totals_h1",
  "alternate_totals_h1",
] as const;

/**
 * Every soccer market key requested beyond the surface h2h/spreads/totals.
 * Board, verification and owner controls all read this one list.
 */
export const SOCCER_EXTRA_MARKET_KEYS = [
  DOUBLE_CHANCE_MARKET_KEY,
  BTTS_MARKET_KEY,
  DRAW_NO_BET_MARKET_KEY,
  FIRST_HALF_RESULT_MARKET_KEY,
  ...FIRST_HALF_TOTAL_MARKET_KEYS,
];
