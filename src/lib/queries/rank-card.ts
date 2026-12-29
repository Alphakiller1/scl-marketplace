import "server-only";

import { cache } from "react";

import {
  LEADERBOARD_SCOPE_WINDOWS,
  sortLeaderboard,
  type LeaderboardWindow,
} from "@/lib/leaderboard";
import { getLeaderboardResult } from "@/lib/queries/leaderboard";
import {
  RANK_CARD_ALL_SPORTS,
  RANK_CARD_CATEGORIES,
  RANK_CARD_MIN_PICKS,
  RANK_CARD_TOP_N,
  isPublishablePlacement,
  sortPlacements,
  type RankPlacement,
} from "@/lib/rank-card";

/**
 * Every standing this capper could honestly publish.
 *
 * Cost note: the expensive half of a board read is fetching the profiles,
 * which depends on the window and sport but NOT on the sort. So each board is
 * loaded once and sorted three ways in memory with the board's own
 * `sortLeaderboard` — three categories cost one query, not three, and the
 * resulting rank is the same number the public board would show.
 *
 * The board set is bounded two ways: sports are only those the capper has
 * actually played, and a window is skipped when the capper has nothing in it.
 */
async function loadRankPlacements(
  capperId: string,
  sports: readonly string[],
): Promise<RankPlacement[]> {
  const boards: { window: LeaderboardWindow; sport: string }[] = [];
  for (const scope of LEADERBOARD_SCOPE_WINDOWS) {
    for (const sport of [RANK_CARD_ALL_SPORTS, ...sports]) {
      boards.push({ window: scope.key, sport });
    }
  }

  const found = await Promise.all(
    boards.map(async ({ window, sport }) => {
      const result = await getLeaderboardResult({
        window,
        sport,
        minPicks: RANK_CARD_MIN_PICKS,
      });
      if (result.failed || !result.cappers.length) return [];

      const placements: RankPlacement[] = [];
      for (const category of RANK_CARD_CATEGORIES) {
        const ordered = sortLeaderboard(result.cappers, category.key, "desc");
        const index = ordered.findIndex((c) => c.id === capperId);
        if (index < 0) continue;
        const me = ordered[index];
        if (!me) continue;
        const placement: RankPlacement = {
          category: category.key,
          window,
          sport,
          rank: index + 1,
          pool: ordered.length,
          value:
            category.key === "units"
              ? me.units
              : category.key === "roi"
                ? me.roi
                : me.winPct,
          settled: me.settledPicks ?? 0,
          record: me.record,
          units: me.units,
          roi: me.roi,
          winPct: me.winPct,
        };
        // Top 20 and at/above the sample floor, checked in one place.
        if (isPublishablePlacement(placement)) placements.push(placement);
      }
      return placements;
    }),
  );

  return sortPlacements(found.flat());
}

export type RankPlacements = {
  placements: RankPlacement[];
  /** Copy for the studio when nothing qualifies — says which gate was missed. */
  topN: number;
  minPicks: number;
};

/**
 * Called only behind the capper session gate. `sports` should be the sports
 * this capper has settled picks in; passing none still checks the
 * cross-sport board.
 */
export const getRankPlacements = cache(async function getRankPlacements(
  capperId: string,
  sports: readonly string[] = [],
): Promise<RankPlacements> {
  const unique = [...new Set(sports.filter(Boolean))].sort();
  const placements = capperId ? await loadRankPlacements(capperId, unique) : [];
  return { placements, topN: RANK_CARD_TOP_N, minPicks: RANK_CARD_MIN_PICKS };
});
