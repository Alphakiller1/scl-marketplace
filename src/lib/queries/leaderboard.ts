import "server-only";

import { cache } from "react";
import type { Outcome } from "@prisma/client";

import { cachedQuery } from "@/lib/cached-query";
import { etYmd } from "@/lib/et-day";
import { withTransientDatabaseRetry } from "@/lib/database-retry";
import { prisma } from "@/lib/prisma";
import {
  buildPerformanceTrend,
  DEFAULT_LEADERBOARD_LIMIT,
  leaderboardParlayDateFilter,
  leaderboardPlayDateFilter,
  partitionLeaderboard,
  type LeaderboardFilters,
} from "@/lib/leaderboard";
import { UNIT_MIN } from "@/lib/constants";
import { stakeFromStored } from "@/lib/extreme-stake";
import { hasQaNoteMarker } from "@/lib/public-eligibility";
import { prismaExcludeTestHandlesLive } from "@/lib/public-eligibility-prisma";
import {
  computeCapperStats,
  computeStatsBySport,
  type SportStats,
  type StatsBaseline,
} from "@/lib/stats";
import {
  computeVerifiedShare,
  allLegsVerified,
  describedLegs,
  isVerifiedTier,
  PARLAY_LEG_SCAN,
} from "@/lib/verification";
import type { CapperSummary, FormResult } from "@/lib/mock";
import { resolveStorefrontIdentity } from "@/lib/storefront";
import {
  computeCapperActivity,
  publicCapperActivityCutoff,
} from "@/lib/capper-activity";
import { hasClvColumns } from "@/lib/results/schema-features";
import { activePublicPackageWhere } from "@/lib/public-packages";
import { parlayReportingSport } from "@/lib/parlay-sport";
import {
  allTimeLegacyRecordWhere,
  carriedResultsFromLegacyRows,
  completedYearLegacyRows,
  completedYearLegacyScopes,
  legacySnapshotCapturedAt,
  profileLegacyRecordWhere,
  getYtdLegacyBaseline,
  ytdSnapshotRows,
  lifetimeGradedSample,
  sportTableLegacyRecordWhere,
  statsBaselineFromLegacyRows,
} from "@/lib/legacy-all-time";

/**
 * Live leaderboard data — computed from real plays, never fabricated. Only
 * cappers with a public handle (User.username) are ranked. When the database
 * is empty the board is empty (honest); pages render an empty state, not mock.
 */

const DEFAULT_FILTERS: LeaderboardFilters = {
  sport: "ALL",
  window: "all",
  sort: "units",
  direction: "desc",
  minPicks: 0,
  verifiedOnly: false,
  search: "",
  limit: DEFAULT_LEADERBOARD_LIMIT,
};

/**
 * How long the all-capper aggregates stay cached. Every write that changes a
 * public record — grading (cron, Grade completed, single and bulk corrections),
 * profile edits, account status — expires the `leaderboard` tag at once, so
 * this only bounds how long a rolling window or a newly posted pick can lag.
 * It was 60s; each miss re-reads every capper's full history, and at 60s that
 * was ~1,170 full-table reads a day (2026-11-13, pg_stat_statements).
 */
export const LEADERBOARD_CACHE_SECONDS = 300;

/** The finished Eastern year a last-year board describes. */
function completedYearFor(
  window: LeaderboardFilters["window"],
  now: Date,
): number | undefined {
  return window === "last-year"
    ? Number(etYmd(now).slice(0, 4)) - 1
    : undefined;
}

async function fetchRankableProfiles(
  filters: LeaderboardFilters,
  clvReady: boolean,
  capperIds?: string[],
  now = new Date(),
) {
  const playWindow = leaderboardPlayDateFilter(filters.window, now);
  const parlayWindow = leaderboardParlayDateFilter(filters.window, now);
  const activityCutoff = publicCapperActivityCutoff();
  // A finished year's standings are history: going quiet afterwards must not
  // remove a capper from them. Annual Honors ranks the same field, so the 30-day
  // rule here would hide award contenders, or a winner. Membership is instead
  // having a result in that year, graded or carried.
  const completedYear = completedYearFor(filters.window, now);
  const carriedScopes =
    completedYear != null ? completedYearLegacyScopes(completedYear) : [];
  const listed =
    completedYear != null
      ? [
          {
            plays: {
              some: { parlayId: null, units: { gte: UNIT_MIN }, ...playWindow },
            },
          },
          { parlays: { some: { units: { gte: UNIT_MIN }, ...parlayWindow } } },
          ...(carriedScopes.length
            ? [{ legacyRecords: { some: { scope: { in: carriedScopes } } } }]
            : []),
        ]
      : [
          { plays: { some: { createdAt: { gte: activityCutoff } } } },
          { parlays: { some: { createdAt: { gte: activityCutoff } } } },
        ];
  const excludeTest = await prismaExcludeTestHandlesLive();

  return prisma.capperProfile.findMany({
    where: {
      ...(capperIds ? { id: { in: capperIds } } : undefined),
      ...(capperIds
        ? {}
        : {
            OR: listed,
          }),
      user: {
        username: { not: null },
        accountStatus: "ACTIVE",
        ...excludeTest,
        ...(filters.verifiedOnly
          ? { emailVerified: { not: null } }
          : undefined),
        ...(filters.search
          ? {
              username: {
                contains: filters.search,
                mode: "insensitive" as const,
              },
            }
          : undefined),
      },
    },
    select: {
      id: true,
      avatarUrl: true,
      bannerUrl: true,
      headline: true,
      bio: true,
      specialties: true,
      storefrontTitle: true,
      storefrontDescription: true,
      storefrontEnabled: true,
      isLegacy: true,
      sports: true,
      books: true,
      createdAt: true,
      user: {
        select: { username: true, emailVerified: true },
      },
      plays: {
        where: {
          // Parlay legs are display-only components of their parent; the parlay is the
          // position of record. Excluding legs here keeps record/units/ROI from
          // double-counting once parlays land (parlay rows are added to stats then).
          parlayId: null,
          units: { gte: UNIT_MIN },
          ...(filters.sport !== "ALL" ? { sport: filters.sport } : undefined),
          ...playWindow,
        },
        select: {
          outcome: true,
          units: true,
          profitUnits: true,
          sport: true,
          createdAt: true,
          gradedAt: true,
          verificationTier: true,
          notes: true,
          ...(clvReady ? { clvPts: true } : {}),
        },
        orderBy: { createdAt: "asc" },
      },
      // All-sports headline: PRE_IMPORT + prior years. A sport filter reads
      // CURRENT_YEAR + prior years so NFL matches the old site's year page
      // instead of the leftover after imported slips.
      legacyRecords: {
        where: {
          ...(filters.sport === "ALL"
            ? filters.window === "year"
              ? profileLegacyRecordWhere
              : allTimeLegacyRecordWhere
            : sportTableLegacyRecordWhere),
          sport: filters.sport === "ALL" ? "ALL" : filters.sport,
        },
        select: {
          scope: true,
          sport: true,
          capturedAt: true,
          wins: true,
          losses: true,
          pushes: true,
          unitsRisked: true,
          unitsNet: true,
        },
      },
      packages: {
        where: activePublicPackageWhere,
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          title: true,
          trackingUrls: {
            select: { slug: true },
            orderBy: { createdAt: "asc" },
            take: 1,
          },
        },
      },
      // Parlays are positions of record alongside straight plays. Reporting
      // assigns single-sport parlays to that sport and mixed parlays to one
      // Cross-Sports bucket below.
      parlays: {
        where: {
          ...parlayWindow,
          units: { gte: UNIT_MIN },
        },
        select: {
          outcome: true,
          units: true,
          profitUnits: true,
          createdAt: true,
          gradedAt: true,
          legs: {
            select: { sport: true, verificationTier: true },
            take: PARLAY_LEG_SCAN,
            orderBy: { id: "asc" },
          },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
}

type ProfileRow = Awaited<ReturnType<typeof fetchRankableProfiles>>[number];

/** Graded positions per capper across their whole record, window ignored. */
type LifetimeGradedByCapper = Map<string, number>;

const SETTLED_OUTCOMES: Outcome[] = ["WIN", "LOSS", "PUSH"];

/**
 * How many graded positions each capper has ever had.
 *
 * The main profile query filters plays to the selected window, so the count it
 * produces cannot answer "does this capper have a track record" — under a 1D
 * filter it reports how many picks were on yesterday's slate. Two grouped
 * counts are cheap, run once per board rather than per capper, and keep the
 * windowed figures on the row exactly as they were.
 *
 * Legacy carried results are added per capper in `summarize`, since those live
 * on the profile rows already fetched.
 */
async function fetchLifetimeGraded(
  capperIds: string[],
): Promise<LifetimeGradedByCapper> {
  const totals: LifetimeGradedByCapper = new Map();
  if (capperIds.length === 0) return totals;

  const [plays, parlays] = await Promise.all([
    prisma.play.groupBy({
      by: ["capperId"],
      where: {
        capperId: { in: capperIds },
        parlayId: null,
        units: { gte: UNIT_MIN },
        outcome: { in: SETTLED_OUTCOMES },
      },
      _count: { _all: true },
    }),
    prisma.parlay.groupBy({
      by: ["capperId"],
      where: {
        capperId: { in: capperIds },
        units: { gte: UNIT_MIN },
        outcome: { in: SETTLED_OUTCOMES },
      },
      _count: { _all: true },
    }),
  ]);

  for (const row of [...plays, ...parlays]) {
    totals.set(row.capperId, (totals.get(row.capperId) ?? 0) + row._count._all);
  }
  return totals;
}

function topSport(sports: string[], fallback?: string): string {
  if (sports.length === 0) return fallback ?? "—";
  const counts = new Map<string, number>();
  for (const s of sports) counts.set(s, (counts.get(s) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/** Recent form + current streak from settled outcomes, oldest → newest. */
function deriveForm(settled: Outcome[]): {
  recentForm: FormResult[];
  streak: number;
} {
  const forms = settled.map((o) =>
    o === "WIN" ? "W" : o === "LOSS" ? "L" : "P",
  ) as FormResult[];

  let streak = 0;
  for (let i = forms.length - 1; i >= 0; i--) {
    const f = forms[i];
    if (f === "P") continue; // a push is neutral — skip it, don't break the streak
    if (streak === 0) streak = f === "W" ? 1 : -1;
    else if (streak > 0 && f === "W") streak++;
    else if (streak < 0 && f === "L") streak--;
    else break;
  }

  return { recentForm: forms.slice(-6), streak };
}

/**
 * Carried-over totals only apply to the all-time board and to a completed
 * year, which takes only that year's residual. The trailing windows
 * (7d/30d/90d) are about current form, and the legacy figures are a frozen
 * snapshot from the export date — folding them into a rolling window would
 * make a capper's "past 7 days" grow stale results it never earned that week.
 */
function baselineFor(
  rows: ProfileRow["legacyRecords"],
  applyBaseline: boolean,
): StatsBaseline | null {
  if (!applyBaseline) return null;
  return statsBaselineFromLegacyRows(rows);
}

function summarize(
  p: ProfileRow,
  applyBaseline: boolean,
  lifetimeGradedPositions?: LifetimeGradedByCapper,
  filterSport = "ALL",
  /** Set on the YTD board: carry only an export dated inside this year. */
  ytdAt?: Date,
  /** Set on the last-year board: carry only this year's legacy totals. */
  completedYear?: number,
): CapperSummary | null {
  const username = p.user.username;
  if (!username) return null;

  // Drop QA-noted plays so a stray test note never counts toward a public
  // record, units, ROI, or CLV. The capper's private dashboard is unfiltered.
  const plays = p.plays.filter((pl) => !hasQaNoteMarker(pl.notes));

  // Straight plays + parlays are the capper's positions of record (legs are already
  // excluded from plays). Merge them, oldest → newest, for all aggregations.
  const positions = [
    ...plays.map((pl) => {
      const stake = stakeFromStored(pl.units, pl.profitUnits);
      return {
        sport: pl.sport,
        outcome: pl.outcome,
        units: stake.units,
        profitUnits: stake.profitUnits,
        createdAt: pl.createdAt,
        gradedAt: pl.gradedAt,
        verified: isVerifiedTier(pl.verificationTier),
      };
    }),
    ...p.parlays
      .filter((pa) =>
        filterSport === "ALL"
          ? true
          : parlayReportingSport(describedLegs(pa)) === filterSport,
      )
      .map((pa) => {
        const stake = stakeFromStored(pa.units, pa.profitUnits);
        return {
          sport: parlayReportingSport(describedLegs(pa)),
          outcome: pa.outcome,
          units: stake.units,
          profitUnits: stake.profitUnits,
          createdAt: pa.createdAt,
          gradedAt: pa.gradedAt,
          verified: allLegsVerified(pa),
        };
      }),
  ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  // YTD uses the same export and overlap rule as the profile. A completed year
  // takes only its own totals. Rows left out here still count toward the
  // lifetime sample below.
  const snapshotRows = ytdAt
    ? ytdSnapshotRows(p.legacyRecords, ytdAt)
    : completedYear != null
      ? completedYearLegacyRows(p.legacyRecords, completedYear)
      : p.legacyRecords;
  const legacyBaseline = ytdAt
    ? getYtdLegacyBaseline(snapshotRows, ytdAt, filterSport)
    : baselineFor(snapshotRows, applyBaseline);
  const snapshotAt =
    applyBaseline || legacyBaseline
      ? legacySnapshotCapturedAt(snapshotRows)
      : null;
  const countedPositions = snapshotAt
    ? positions.filter((row) => row.createdAt.getTime() > snapshotAt.getTime())
    : positions;
  const stats = computeCapperStats(
    countedPositions.map((x) => ({
      outcome: x.outcome,
      units: x.units,
      profitUnits: x.profitUnits,
    })),
    legacyBaseline,
  );
  // Form, streak and trend stay play-derived. The legacy export carries totals
  // only — no per-pick sequence — so seeding them here would be inventing a
  // shape the source data never had.
  const performanceTrend = buildPerformanceTrend(
    positions.map((x) => ({ outcome: x.outcome, profitUnits: x.profitUnits })),
  );

  const settledPositions = positions.filter(
    (position) =>
      position.outcome === "WIN" ||
      position.outcome === "LOSS" ||
      position.outcome === "PUSH",
  );
  const relevantSports = [
    ...new Set(settledPositions.map((position) => position.sport)),
  ];
  const settled = settledPositions
    .sort(
      (a, b) =>
        (a.gradedAt ?? a.createdAt).getTime() -
        (b.gradedAt ?? b.createdAt).getTime(),
    )
    .map((x) => x.outcome);
  const { recentForm, streak } = deriveForm(settled);

  const displayName = null; // dormant — public identity is username-only
  const activity = computeCapperActivity(positions.map((x) => x.createdAt));

  // Carried-over results count toward the track record whatever window is
  // selected — they are a settled history, not something that happened this
  // week. Exclude the overlapping YTD snapshot from the lifetime calculation.
  const carriedResults = carriedResultsFromLegacyRows(p.legacyRecords);
  const lifetimeGraded = lifetimeGradedSample({
    windowSettled: stats.settled,
    carriedResults,
    playLifetime: lifetimeGradedPositions?.get(p.id),
    applyBaseline,
  });
  const publicPackages = p.packages.filter((pkg) => pkg.trackingUrls[0]?.slug);

  const clvValues = plays
    .map((pl) =>
      "clvPts" in pl && pl.clvPts != null ? Number(pl.clvPts) : null,
    )
    .filter((v): v is number => v != null && Number.isFinite(v));
  const avgClv =
    clvValues.length > 0
      ? clvValues.reduce((a, b) => a + b, 0) / clvValues.length
      : null;

  return {
    id: p.id,
    name: username,
    handle: username,
    displayName,
    avatarUrl: p.avatarUrl ?? undefined,
    bannerUrl: p.bannerUrl ?? undefined,
    verified: p.user.emailVerified != null,
    resultsVerified:
      stats.settled > 0 &&
      !legacyBaseline &&
      countedPositions.every(
        (position) =>
          position.outcome === "VOID" ||
          position.outcome === "PENDING" ||
          position.verified,
      ),
    // A scoped board describes only the period: a profile's listed sports
    // are not a claim that the capper picked them this week.
    topSport: topSport(relevantSports, applyBaseline ? p.sports[0] : undefined),
    rank: 0, // assigned after sort
    rankDelta: 0, // no historical snapshot yet — honest neutral
    record: { w: stats.wins, l: stats.losses, p: stats.pushes },
    winPct: stats.winPct,
    units: stats.units,
    roi: stats.roi,
    streak,
    recentForm,
    trophies: [],
    settledPicks: stats.settled,
    lifetimeGraded,
    verifiedShare: computeVerifiedShare(plays.map((x) => x.verificationTier)),
    avgClv,
    stakedUnits: stats.stakedUnits,
    performanceTrend,
    lastPlayAt: positions.at(-1)?.createdAt,
    headline: p.headline ?? undefined,
    bio: p.bio ?? undefined,
    specialties: p.specialties.length ? p.specialties : undefined,
    // The leaderboard's sport chips describe the settled positions in the
    // selected period, including the single Cross-Sports parlay bucket.
    sports: relevantSports.length
      ? relevantSports
      : applyBaseline && p.sports.length
        ? p.sports
        : undefined,
    books: p.books.length ? p.books : undefined,
    storefront: resolveStorefrontIdentity({
      username,
      title: p.storefrontTitle,
      description: p.storefrontDescription,
      enabled: p.storefrontEnabled,
    }),
    publicOffers: publicPackages[0]
      ? {
          count: publicPackages.length,
          featuredTitle: publicPackages[0].title,
          purchasePath: `/go/${publicPackages[0].trackingUrls[0]!.slug}`,
        }
      : undefined,
    joinedAt: p.createdAt,
    socials: undefined, // dormant — external links no longer rendered
    isLegacy: p.isLegacy || undefined,
    legacyCarriedResults: legacyBaseline
      ? legacyBaseline.wins + legacyBaseline.losses + legacyBaseline.pushes
      : undefined,
    legacyBaselineUnits: legacyBaseline ? legacyBaseline.units : undefined,
    activity,
  };
}

const withTrophy = (c: CapperSummary, t: string) => {
  if (!c.trophies.includes(t)) c.trophies.push(t);
};

export async function getLeaderboard(
  options: Partial<LeaderboardFilters> = {},
): Promise<CapperSummary[]> {
  return (await getLeaderboardResult(options)).cappers;
}

/**
 * All-time public evidence for a bounded set of marketplace cappers. Reuses
 * the leaderboard's public predicates and summary math without scanning every
 * active account or assigning marketplace ranks.
 */
type PublicCapperEvidence = {
  cappers: CapperSummary[];
  failed: boolean;
  sclBySportByCapperId?: Record<string, SportStats[]>;
};

/**
 * All-time evidence for specific cappers (the /packages register, a profile).
 *
 * Cached like the leaderboard, under the same tag, so a grade or profile edit
 * refreshes it at once. Uncached, /packages re-read every listed capper's whole
 * history (about 16,000 rows for 77 cappers) on every regeneration — the
 * largest single contributor to the 22M play rows a day the app was pulling.
 */
export async function getPublicCapperEvidenceByIds(
  requestedIds: string[],
): Promise<PublicCapperEvidence> {
  const capperIds = [...new Set(requestedIds.filter(Boolean))].sort();
  if (capperIds.length === 0) return { cappers: [], failed: false };
  return getCachedPublicCapperEvidence(JSON.stringify(capperIds));
}

const getCachedPublicCapperEvidence = cachedQuery(
  async (idsKey: string) =>
    loadPublicCapperEvidence(JSON.parse(idsKey) as string[]),
  ["public-capper-evidence-v1"],
  {
    revalidate: LEADERBOARD_CACHE_SECONDS,
    tags: ["leaderboard"],
    isFailure: (result) => result.failed,
  },
);

async function loadPublicCapperEvidence(
  capperIds: string[],
): Promise<PublicCapperEvidence> {
  try {
    const profiles = await withTransientDatabaseRetry(
      async () => {
        const clvReady = await hasClvColumns();
        return fetchRankableProfiles(DEFAULT_FILTERS, clvReady, capperIds);
      },
      { label: "public capper evidence" },
    );
    return {
      // All-time evidence, so carried-over totals apply.
      cappers: profiles
        .map((p) => summarize(p, true))
        .filter((capper): capper is CapperSummary => capper !== null),
      sclBySportByCapperId: Object.fromEntries(
        profiles.map((profile) => [
          profile.id,
          computeStatsBySport([
            ...profile.plays
              .filter((play) => !hasQaNoteMarker(play.notes))
              .map((play) => {
                const stake = stakeFromStored(play.units, play.profitUnits);
                return {
                  sport: play.sport,
                  outcome: play.outcome,
                  units: stake.units,
                  profitUnits: stake.profitUnits,
                };
              }),
            ...profile.parlays.map((parlay) => {
              const stake = stakeFromStored(parlay.units, parlay.profitUnits);
              return {
                sport: parlayReportingSport(describedLegs(parlay)),
                outcome: parlay.outcome,
                units: stake.units,
                profitUnits: stake.profitUnits,
              };
            }),
          ]),
        ]),
      ),
      failed: false,
    };
  } catch (error) {
    console.error(
      "[getPublicCapperEvidenceByIds] database unavailable:",
      error,
    );
    return { cappers: [], failed: true };
  }
}

async function loadLeaderboardResult(filters: LeaderboardFilters): Promise<{
  cappers: CapperSummary[];
  unranked: CapperSummary[];
  failed: boolean;
}> {
  const now = new Date();
  let profiles: ProfileRow[];
  let lifetimeGraded: LifetimeGradedByCapper = new Map();
  try {
    profiles = await withTransientDatabaseRetry(
      async () => {
        const clvReady = await hasClvColumns();
        return fetchRankableProfiles(filters, clvReady, undefined, now);
      },
      { label: "leaderboard read" },
    );
    lifetimeGraded = await withTransientDatabaseRetry(
      () => fetchLifetimeGraded(profiles.map((p) => p.id)),
      { label: "leaderboard lifetime sample" },
    );
  } catch (err) {
    console.error("[getLeaderboard] database unavailable:", err);
    return { cappers: [], unranked: [], failed: true };
  }

  const completedYear = completedYearFor(filters.window, now);
  const cappers = profiles
    .map((p) =>
      summarize(
        p,
        filters.window === "all" || completedYear != null,
        lifetimeGraded,
        filters.sport,
        filters.window === "year" ? now : undefined,
        completedYear,
      ),
    )
    .filter((c): c is CapperSummary => c !== null);

  const { ranked, unranked } = partitionLeaderboard(cappers, filters);

  // Modest, data-derived honors (no fabricated awards) — ranked field only.
  if (ranked.length) {
    const topUnits = [...ranked].sort((a, b) => b.units - a.units)[0];
    if (topUnits.units > 0) withTrophy(topUnits, "Top Units");
    const topRoi = ranked
      .filter((c) => c.units > 0)
      .sort((a, b) => b.roi - a.roi)[0];
    if (topRoi) withTrophy(topRoi, "Top ROI");
    for (const c of ranked) if (c.streak >= 4) withTrophy(c, "Hot Streak");
  }

  return { cappers: ranked, unranked, failed: false };
}

const getCachedLeaderboardResult = cachedQuery(
  async (cacheKey: string) => {
    const filters = JSON.parse(cacheKey) as LeaderboardFilters;
    return loadLeaderboardResult(filters);
  },
  ["leaderboard-result-v4"],
  {
    revalidate: LEADERBOARD_CACHE_SECONDS,
    tags: ["leaderboard"],
    isFailure: (result) => result.failed,
  },
);

export const getLeaderboardResult = cache(async function getLeaderboardResult(
  options: Partial<LeaderboardFilters> = {},
): Promise<{
  cappers: CapperSummary[];
  unranked: CapperSummary[];
  failed: boolean;
}> {
  const filters = { ...DEFAULT_FILTERS, ...options };
  const cacheKey = JSON.stringify({
    sport: filters.sport,
    window: filters.window,
    sort: filters.sort,
    direction: filters.direction ?? "desc",
    minPicks: filters.minPicks,
    verifiedOnly: filters.verifiedOnly,
    search: filters.search,
    limit: filters.limit,
    // Day and calendar scopes mean something different after Eastern midnight.
    // Without the day in the key, the first read of a new day or month could
    // be served the previous one.
    ...(/^(all|\d{2,}d|7d)$/.test(filters.window)
      ? {}
      : { day: etYmd(new Date()) }),
  });
  return getCachedLeaderboardResult(cacheKey);
});
