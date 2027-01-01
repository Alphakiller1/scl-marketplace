import "server-only";

import {
  LEADERBOARD_RECAP_ROWS,
  resolveRecapWindow,
  type AdminHonorRow,
  type AdminRecapData,
  type AdminRecapMetric,
  type AdminRecapRow,
} from "@/lib/admin-recaps";
import { etYmd } from "@/lib/et-day";
import { honorSportLabel, type HonorAward } from "@/lib/honors";
import { getAllHonors } from "@/lib/queries/honors";
import { getLeaderboardResult } from "@/lib/queries/leaderboard";
import type { LeaderboardWindow } from "@/lib/leaderboard";

/**
 * The data behind a site-admin recap.
 *
 * Everything here is already public: the leaderboard the site publishes and
 * the honors it has awarded. The recap is a second rendering of that board,
 * never a private cut of it, so a graphic cannot state a figure a reader
 * cannot go and check. Nothing about a capper that the leaderboard withholds
 * reaches this payload.
 */
export type AdminRecapPayload = AdminRecapData & {
  /** Completed honors periods, newest first, for the period picker. */
  honorsPeriods: { key: string; label: string }[];
  /** True when the leaderboard query soft-failed; the UI says so. */
  failed: boolean;
};

function toRow(
  capper: {
    name: string;
    handle: string;
    avatarUrl?: string;
    record: { w: number; l: number; p: number };
    units: number;
    roi: number;
    verified: boolean;
    resultsVerified?: boolean;
    legacyCarriedResults?: number;
  },
  rank: number,
): AdminRecapRow {
  return {
    rank,
    name: capper.name,
    handle: capper.handle.startsWith("@") ? capper.handle : `@${capper.handle}`,
    ...(capper.avatarUrl ? { avatarUrl: capper.avatarUrl } : {}),
    record: capper.record,
    units: capper.units,
    roi: capper.roi,
    verified: capper.verified,
    resultsVerified: capper.resultsVerified,
    includesLegacy: (capper.legacyCarriedResults ?? 0) > 0,
  };
}

/** Monthly awards for one period, ranked by the chosen column, descending. */
function honorRows(
  awards: readonly HonorAward[],
  periodKey: string,
  metric: AdminRecapMetric,
): AdminHonorRow[] {
  return awards
    .filter(
      (award) => award.period === "monthly" && award.periodKey === periodKey,
    )
    .filter((award) => award.metric === metric)
    .map((award) => ({
      categoryLabel: honorSportLabel(award.sport),
      resultsVerified: award.winner.resultsVerified,
      handle: award.winner.handle.startsWith("@")
        ? award.winner.handle
        : `@${award.winner.handle}`,
      units: award.winner.units,
      roi: award.winner.roi,
    }))
    .sort((a, b) => (metric === "roi" ? b.roi - a.roi : b.units - a.units));
}

/**
 * Board and honors for the admin recap studio.
 *
 * Sorting is always by the metric the graphic will print. The leaderboard's
 * own default sort is units; asking for an ROI recap and rendering a
 * units-sorted board would put the rows in an order the numbers contradict.
 */
export async function getAdminRecapPayload(options: {
  window: LeaderboardWindow;
  sport: string;
  metric: AdminRecapMetric;
  honorsPeriodKey?: string;
  now?: Date;
}): Promise<AdminRecapPayload> {
  const now = options.now ?? new Date();
  const today = etYmd(now);

  const [board, awards] = await Promise.all([
    getLeaderboardResult({
      window: resolveRecapWindow(options.window, today),
      sport: options.sport,
      sort: options.metric,
      direction: "desc",
      limit: LEADERBOARD_RECAP_ROWS,
    }),
    getAllHonors(),
  ]);

  const monthly = awards.filter((award) => award.period === "monthly");
  const honorsPeriods = [
    ...new Map(
      monthly.map((award) => [award.periodKey, award.periodLabel]),
    ).entries(),
  ]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => b.key.localeCompare(a.key));

  const periodKey = options.honorsPeriodKey || honorsPeriods[0]?.key || "";

  return {
    today,
    rows: board.cappers
      .slice(0, LEADERBOARD_RECAP_ROWS)
      .map((capper, index) => toRow(capper, index + 1)),
    honors: honorRows(awards, periodKey, options.metric),
    honorsPeriodLabel:
      honorsPeriods.find((period) => period.key === periodKey)?.label ?? "",
    honorsPeriods,
    failed: board.failed,
  };
}
