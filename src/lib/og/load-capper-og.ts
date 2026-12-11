import "server-only";

import {
  isProfilePerfWindow,
  profilePerfWindowLabel,
  type ProfilePerfWindow,
} from "@/lib/profile-performance-windows";
import { getPublicCapperByHandle } from "@/lib/queries/capper";
import type { CapperOgPayload } from "@/lib/og/tokens";

/**
 * Compact capper payload for OG cards.
 *
 * Default: the same all-time stats as the profile header. With `window`, the
 * card reports that scope instead, so a recap caption linking to
 * `/cappers/<handle>?window=30d` unfurls a thumbnail showing the 30-day
 * figures the graphic claims rather than an all-time card that contradicts it.
 *
 * Targeted handle lookup; never scan the activity-gated leaderboard (inactive
 * legacy cappers would disappear from share cards).
 */
export async function getCapperOgPayload(
  handle: string,
  window?: string | null,
): Promise<CapperOgPayload | null> {
  const data = await getPublicCapperByHandle(handle);
  if (!data) return null;
  const { capper } = data;
  const scope: ProfilePerfWindow | null = isProfilePerfWindow(window)
    ? window
    : null;

  const base = {
    handle: capper.handle,
    verified: capper.verified,
    topSport: capper.topSport,
  };

  if (!scope || scope === "all") {
    return {
      ...base,
      record: capper.record,
      units: capper.units,
      roi: capper.roi,
      settledPicks: capper.settledPicks ?? 0,
      performanceTrend: capper.performanceTrend ?? [0],
      periodLabel: scope ? profilePerfWindowLabel(scope) : undefined,
    };
  }

  const { stats } = data.windowStats[scope];
  // The scope's own cumulative-units points, so the sparkline ends on the
  // units the card's metric row reports.
  const points = data.chartSeries?.[scope]?.points.map((point) => point.units);

  return {
    ...base,
    record: { w: stats.wins, l: stats.losses, p: stats.pushes },
    units: stats.units,
    roi: stats.roi,
    settledPicks: stats.settled,
    performanceTrend: points?.length ? points : [0],
    periodLabel: profilePerfWindowLabel(scope),
  };
}
