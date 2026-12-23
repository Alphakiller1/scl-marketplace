import "server-only";

import { cachedQuery } from "@/lib/cached-query";
import { UNIT_MIN } from "@/lib/constants";
import { withTransientDatabaseRetry } from "@/lib/database-retry";
import { prisma } from "@/lib/prisma";
import { prismaExcludeTestHandlesLive } from "@/lib/public-eligibility-prisma";
import {
  RESULTS_CLIFF_WARNING_DAYS,
  RESULTS_LOOKBACK_DAYS,
} from "@/lib/results/lookback";
import { expectedFinalAt } from "@/lib/results/grading-window";
import { isAutoGradeBlocked } from "@/lib/results/match";
import {
  dailyDeadlineState,
  type DailyGradingDeadline,
} from "@/lib/results/daily-deadline";

/** Pending past this lag → pipeline UNHEALTHY (Task A). */
const UNHEALTHY_PENDING_HOURS = 24;

export type GradingHealthStatus = "HEALTHY" | "UNHEALTHY";

export type GradingHealthReport = {
  status: GradingHealthStatus;
  /** Back-compat: true when status === HEALTHY. */
  healthy: boolean;
  /** PENDING plays with eventStartsAt older than 24h. */
  pendingPast24h: number;
  /** PENDING plays beyond the sport-specific maximum expected final window. */
  pendingPastExpectedFinal: number;
  /** PENDING parlay legs beyond the final window (diagnostic, not positions). */
  pendingParlayLegsPastExpectedFinal: number;
  /** Distinct parlay tickets affected by overdue pending legs. */
  affectedParlaysPastExpectedFinal: number;
  /**
   * PENDING plays whose start is older than (LOOKBACK - 1) days — about to
   * become permanently ungradeable via the live scores feed (Task C).
   */
  cliffRisk: number;
  lookbackDays: number;
  cliffWarningDays: number;
  dailyDeadline: DailyGradingDeadline;
};

async function publicPendingCapperFilter() {
  return {
    user: {
      accountStatus: "ACTIVE" as const,
      username: { not: null },
      ...(await prismaExcludeTestHandlesLive()),
    },
  };
}

/**
 * Grading pipeline health for public honesty copy + cron diagnostics.
 * UNHEALTHY for overdue automatic grading or any previous-slate play that
 * missed its 5 a.m. Eastern target, including manual-only plays and legs.
 */
export async function getGradingHealthReport(
  now = new Date(),
): Promise<GradingHealthReport> {
  const past24h = new Date(
    now.getTime() - UNHEALTHY_PENDING_HOURS * 60 * 60 * 1000,
  );
  const cliffBefore = new Date(
    now.getTime() - RESULTS_CLIFF_WARNING_DAYS * 24 * 60 * 60 * 1000,
  );
  const publicCapper = await publicPendingCapperFilter();

  // Keep `listOverduePendingPlays` on this same public-record set. Parlay
  // legs are units=0 and are inventoried separately below so they cannot be
  // mistaken for additional betting positions.
  const baseWhere = {
    outcome: "PENDING" as const,
    status: "COMMITTED" as const,
    eventStartsAt: { not: null },
    units: { gte: UNIT_MIN },
    capper: publicCapper,
  };

  const pendingPast24h = await withTransientDatabaseRetry(
    () =>
      prisma.play.count({
        where: {
          ...baseWhere,
          eventStartsAt: { not: null, lt: past24h },
        },
      }),
    { label: "grading health pending count" },
  );
  const cliffRisk = await withTransientDatabaseRetry(
    () =>
      prisma.play.count({
        where: {
          ...baseWhere,
          eventStartsAt: { not: null, lt: cliffBefore },
        },
      }),
    { label: "grading health cliff count" },
  );

  const pendingCandidates = await withTransientDatabaseRetry(
    () =>
      prisma.play.findMany({
        where: baseWhere,
        select: { sport: true, market: true, eventStartsAt: true },
        orderBy: { eventStartsAt: "asc" as const },
      }),
    { label: "grading health expected-final inventory" },
  );
  const pendingPastExpectedFinal = pendingCandidates.filter(
    (play) =>
      play.eventStartsAt != null &&
      !isAutoGradeBlocked(play) &&
      expectedFinalAt(play.sport, play.eventStartsAt) <= now,
  ).length;

  const pendingParlayCandidates = await withTransientDatabaseRetry(
    () =>
      prisma.play.findMany({
        where: {
          outcome: "PENDING",
          status: "COMMITTED",
          eventStartsAt: { not: null },
          parlayId: { not: null },
          capper: publicCapper,
        },
        select: {
          sport: true,
          market: true,
          eventStartsAt: true,
          parlayId: true,
        },
        orderBy: { eventStartsAt: "asc" as const },
      }),
    { label: "grading health overdue parlay-leg inventory" },
  );
  const overdueParlayLegs = pendingParlayCandidates.filter(
    (play) =>
      play.eventStartsAt != null &&
      !isAutoGradeBlocked(play) &&
      expectedFinalAt(play.sport, play.eventStartsAt) <= now,
  );
  const pendingParlayLegsPastExpectedFinal = overdueParlayLegs.length;
  const affectedParlaysPastExpectedFinal = new Set(
    overdueParlayLegs.flatMap((play) =>
      play.parlayId == null ? [] : [play.parlayId],
    ),
  ).size;

  const dailyCandidates = await withTransientDatabaseRetry(
    () =>
      prisma.play.findMany({
        where: {
          outcome: "PENDING",
          status: "COMMITTED",
          capper: publicCapper,
          OR: [{ parlayId: { not: null } }, { units: { gte: UNIT_MIN } }],
        },
        select: { eventStartsAt: true, createdAt: true, parlayId: true },
      }),
    { label: "grading health daily-deadline inventory" },
  );
  // Unlike expected-final diagnostics, this includes manual-only markets and
  // missing schedule metadata. No unfinished prior slate can report healthy
  // after 5 a.m.; 7 a.m. is the hard exception deadline, not another exclusion.
  const { summary: dailyDeadline } = dailyDeadlineState(dailyCandidates, now);

  const status: GradingHealthStatus =
    pendingPastExpectedFinal > 0 ||
    pendingParlayLegsPastExpectedFinal > 0 ||
    dailyDeadline.pastTarget > 0
      ? "UNHEALTHY"
      : "HEALTHY";

  return {
    status,
    healthy: status === "HEALTHY",
    pendingPast24h,
    pendingPastExpectedFinal,
    pendingParlayLegsPastExpectedFinal,
    affectedParlaysPastExpectedFinal,
    cliffRisk,
    lookbackDays: RESULTS_LOOKBACK_DAYS,
    cliffWarningDays: RESULTS_CLIFF_WARNING_DAYS,
    dailyDeadline,
  };
}

/**
 * Boolean helper used by public Ticket copy.
 *
 * Soft-fails, unlike {@link getGradingHealthReport}, which keeps throwing so
 * the admin diagnostics page and the grading cron surface a real outage.
 *
 * The public ledger reads this one. `withTransientDatabaseRetry` rethrows once
 * the retries are spent, and `/picks` has no error boundary above it, so an
 * unreachable database took the whole page down — including the "Couldn't load
 * public picks" state the page already renders for exactly this situation. Its
 * two sibling reads (`getLeaderboardResult`, `getPublicRecentPickRows`) both
 * return `failed: true` instead of throwing; this one probe did not, so it
 * crashed the render before the degraded branch could be reached.
 *
 * Unknown health resolves to NOT healthy on purpose. The flag decides between
 * "GRADES AUTOMATICALLY" and "GRADING DELAYED" on a public receipt, and the
 * first is a promise — one we have no basis to make when the probe just failed.
 *
 * Cached for 60s, because `/picks` awaited the full report on every request to
 * read this one boolean. The report is six sequential round trips (a test-handle
 * probe, two counts, three inventories); each executes in about 2ms, but on the
 * pooler the per-trip overhead dominates, and together they were most of a
 * ~2.3s page. `getGradingHealthReport` itself stays uncached so admin
 * diagnostics and the grading cron keep reading live state.
 *
 * The try/catch sits OUTSIDE the cache on purpose: a loader that throws caches
 * nothing, so a transient outage degrades this one request rather than pinning
 * "GRADING DELAYED" onto every public receipt for the next minute.
 */
const getCachedGradingHealth = cachedQuery(
  async () => (await getGradingHealthReport()).healthy,
  ["grading-health-public-v1"],
  { revalidate: 60, tags: ["leaderboard", "grading-health"] },
);

export async function getGradingHealth(): Promise<boolean> {
  try {
    return await getCachedGradingHealth();
  } catch (error) {
    console.error("[getGradingHealth] database unavailable:", error);
    return false;
  }
}
