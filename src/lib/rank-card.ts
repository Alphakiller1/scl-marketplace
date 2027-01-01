/**
 * Rank cards — a capper publishing where they stand on the leaderboard.
 *
 * A placement is only publishable if a visitor can go to the board and see it.
 * That is the whole integrity rule, and it is why this module reuses the
 * board's own `sortLeaderboard` and `isLeaderboardEligible` rather than
 * re-deriving an order: a card that disagrees with the board is a false claim,
 * however flattering.
 */

import { bareHandle } from "@/lib/identity";
import type { LeaderboardWindow, LeaderboardSort } from "@/lib/leaderboard";
import { LEADERBOARD_WINDOWS } from "@/lib/leaderboard";

/** Only a placing this high may be published. */
export const RANK_CARD_TOP_N = 20;

/**
 * Settled picks a capper needs in scope before a placing is publishable.
 *
 * The public board defaults to `minPicks: 0`, which would let two settled
 * picks produce "#1 in ROI". Owner decision (2026-12-29): 10. That is the
 * board's own lowest non-zero tier, and it is deliberately permissive, so
 * every card prints its sample size next to the rank — a reader can see a
 * 10-pick win rate for what it is.
 */
export const RANK_CARD_MIN_PICKS = 10;

/** The three categories a capper may publish. Each is a board sort. */
export const RANK_CARD_CATEGORIES = [
  { key: "units", label: "Units", headline: "NET UNITS" },
  { key: "roi", label: "ROI", headline: "ROI" },
  { key: "winPct", label: "Win rate", headline: "WIN RATE" },
] as const satisfies readonly {
  key: LeaderboardSort;
  label: string;
  headline: string;
}[];

export type RankCardCategory = (typeof RANK_CARD_CATEGORIES)[number]["key"];

export const RANK_CARD_CATEGORY_KEYS = RANK_CARD_CATEGORIES.map(
  (c) => c.key,
) as readonly RankCardCategory[];

/** Sentinel for the cross-sport board, matching LeaderboardFilters.sport. */
export const RANK_CARD_ALL_SPORTS = "ALL";

/** One publishable standing: this capper, this board, this category. */
export type RankPlacement = {
  category: RankCardCategory;
  window: LeaderboardWindow;
  /** "ALL" for the cross-sport board, else a sport key. */
  sport: string;
  /** 1-based place on that board. */
  rank: number;
  /** How many cappers were ranked on it — the "of 112" in "#7 of 112". */
  pool: number;
  /** The capper's value for this category, already in display units. */
  value: number;
  /** Settled picks behind the value, printed on the card. */
  settled: number;
  /**
   * The rest of the capper's line on that same board.
   *
   * Every figure the card prints has to come from one window, or the card
   * lies by juxtaposition: a 30-day rank beside a career record reads as a
   * career rank. These are the board's own numbers for the same scope.
   */
  record: { w: number; l: number; p: number };
  units: number;
  roi: number;
  winPct: number;
};

export function rankCardCategoryLabel(category: RankCardCategory): string {
  return (
    RANK_CARD_CATEGORIES.find((c) => c.key === category)?.label ?? category
  );
}

export function rankCardCategoryHeadline(category: RankCardCategory): string {
  return (
    RANK_CARD_CATEGORIES.find((c) => c.key === category)?.headline ?? category
  );
}

export function rankCardWindowLabel(window: LeaderboardWindow): string {
  return LEADERBOARD_WINDOWS.find((w) => w.key === window)?.longLabel ?? window;
}

/**
 * Is this standing publishable?
 *
 * Top 20 and at or above the sample floor. A rank of 0 means the board left
 * the capper unranked ("building a record"), which is never publishable.
 */
export function isPublishablePlacement(placement: {
  rank: number;
  settled: number;
}): boolean {
  return (
    placement.rank >= 1 &&
    placement.rank <= RANK_CARD_TOP_N &&
    placement.settled >= RANK_CARD_MIN_PICKS
  );
}

/**
 * Best first, so the studio can default to a capper's strongest honest claim.
 *
 * Rank wins; then the cross-sport board over a single sport, because "#8 on
 * SCL" is a bigger claim than "#8 in NHL"; then the longer window, because it
 * rests on more evidence; then the larger sample.
 */
const WINDOW_WEIGHT: Record<LeaderboardWindow, number> = {
  "1d": 0,
  "7d": 1,
  "14d": 2,
  "30d": 3,
  month: 3,
  "last-month": 3,
  "90d": 4,
  quarter: 4,
  "last-quarter": 4,
  year: 5,
  "last-year": 5,
  all: 6,
};

export function sortPlacements(placements: RankPlacement[]): RankPlacement[] {
  return [...placements].sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(b.sport === RANK_CARD_ALL_SPORTS) -
        Number(a.sport === RANK_CARD_ALL_SPORTS) ||
      WINDOW_WEIGHT[b.window] - WINDOW_WEIGHT[a.window] ||
      b.settled - a.settled ||
      a.category.localeCompare(b.category),
  );
}

/** Stable identity for a placement, for select options and saved settings. */
export function placementId(placement: {
  category: RankCardCategory;
  window: LeaderboardWindow;
  sport: string;
}): string {
  return `${placement.category}:${placement.window}:${placement.sport}`;
}

export function findPlacement(
  placements: RankPlacement[],
  id: string | undefined,
): RankPlacement | undefined {
  if (!id) return undefined;
  return placements.find((p) => placementId(p) === id);
}

/**
 * A field too small for a percentage to mean anything.
 *
 * "Top 50%" of a four-capper board is noise dressed as evidence, so below
 * this the card prints the rank and the pool and says nothing more.
 */
export const RANK_CARD_MIN_POOL_FOR_SHARE = 10;

/**
 * Where this placement sits in its field, as a whole percent.
 *
 * Derived from the two numbers already printed on the card - the rank and
 * the pool - so it adds no claim the board has not already made. Rounded
 * UP, because rounding a rank down is the direction that flatters: #7 of
 * 112 is "top 7%", never "top 6%".
 */
export function placementFieldShare(placement: RankPlacement): number | null {
  const { rank, pool } = placement;
  if (rank < 1 || pool < RANK_CARD_MIN_POOL_FOR_SHARE) return null;
  return Math.min(100, Math.max(1, Math.ceil((rank / pool) * 100)));
}

/**
 * The fraction of the field finishing at or below this placement, 0..1 - what
 * the rank dial fills. #1 closes the ring; a rank at the foot of its board
 * barely opens it, which is the point: the arc is the claim drawn to scale.
 */
export function placementFieldArc(placement: RankPlacement): number {
  const { rank, pool } = placement;
  if (pool < 1 || rank < 1) return 0;
  return Math.min(1, Math.max(0, (pool - rank + 1) / pool));
}

/** "#7 of 112" — the pool is what stops a rank reading as bigger than it is. */
export function placementRankLabel(placement: RankPlacement): string {
  return `#${placement.rank} of ${placement.pool}`;
}

/** "ROI · Past 30 Days" or "ROI · NBA · Past 30 Days". */
export function placementScopeLabel(placement: RankPlacement): string {
  const parts = [rankCardCategoryLabel(placement.category)];
  if (placement.sport !== RANK_CARD_ALL_SPORTS) parts.push(placement.sport);
  parts.push(rankCardWindowLabel(placement.window));
  return parts.join(" \u00b7 ");
}

/**
 * Find a capper's row on a board.
 *
 * The join key is the handle, not an id. The leaderboard is built from
 * `prisma.capperProfile`, so a board row's `id` is the CapperProfile id,
 * while the recap pipeline works in User ids — comparing the two silently
 * matched nobody and left the rank card greyed out for every capper. The
 * handle is the public identity, it is unique, and both sides already have
 * it, so it is the key that cannot drift.
 */
export function matchesHandle(
  row: { handle?: string | null },
  handle: string | null | undefined,
): boolean {
  const want = bareHandle(handle)?.toLowerCase();
  const got = bareHandle(row.handle)?.toLowerCase();
  return !!want && !!got && want === got;
}
