import "server-only";

import type { PackageEvidence } from "@/lib/package-register";
import { cachedQuery } from "@/lib/cached-query";
import { summarizePackagePositions } from "@/lib/package-performance";
import { withTransientDatabaseRetry } from "@/lib/database-retry";
import {
  buildProfileChartSeries,
  type ProfileChartSeries,
} from "@/lib/profile-chart-window";
import { prisma } from "@/lib/prisma";
import { hasQaNoteMarker, isValidPublicStake } from "@/lib/public-eligibility";
import { stakeFromStored } from "@/lib/extreme-stake";

export type PackagePerformanceProfile = {
  chartSeries: ProfileChartSeries;
  chartSeriesBySport: Record<string, ProfileChartSeries>;
  sports: string[];
};

type PackageEvidenceResult = {
  evidence: Record<string, PackageEvidence | null>;
  failed: boolean;
};

/**
 * Records only, for the /packages register, which shows no charts.
 *
 * The register covers every listed package, so it reads about 27,000 linked
 * picks. It is cached under the `leaderboard` tag: a grade refreshes it at
 * once, and otherwise it is reread every five minutes instead of on every
 * page rebuild.
 */
export async function getPackageRecordEvidence(
  packageIds: string[],
): Promise<PackageEvidenceResult> {
  const ids = [...new Set(packageIds.filter(Boolean))].sort();
  if (ids.length === 0) return { evidence: {}, failed: false };
  return getCachedPackageRecordEvidence(JSON.stringify(ids));
}

const getCachedPackageRecordEvidence = cachedQuery(
  async (idsKey: string): Promise<PackageEvidenceResult> => {
    const { evidence, failed } = await loadPackagePerformance(
      JSON.parse(idsKey) as string[],
      false,
    );
    return { evidence, failed };
  },
  ["package-record-evidence-v1"],
  {
    revalidate: 300,
    tags: ["leaderboard"],
    isFailure: (result) => result.failed,
  },
);

/** Records plus chart series, for one capper's profile. */
export async function getPackagePerformanceEvidence(packageIds: string[]) {
  return loadPackagePerformance(packageIds, true);
}

async function loadPackagePerformance(
  packageIds: string[],
  withCharts: boolean,
): Promise<{
  evidence: Record<string, PackageEvidence | null>;
  profiles: Record<string, PackagePerformanceProfile>;
  failed: boolean;
}> {
  if (packageIds.length === 0) {
    return { evidence: {}, profiles: {}, failed: false };
  }
  try {
    const packages = await withTransientDatabaseRetry(
      () =>
        prisma.package.findMany({
          where: { id: { in: packageIds } },
          select: {
            id: true,
            playLinks: {
              where: { play: { parlayId: null } },
              select: {
                play: {
                  select: {
                    outcome: true,
                    units: true,
                    profitUnits: true,
                    createdAt: true,
                    sport: true,
                    notes: true,
                  },
                },
              },
            },
            parlayLinks: {
              select: {
                parlay: {
                  select: { outcome: true, units: true, profitUnits: true },
                },
              },
            },
          },
        }),
      { label: "package performance evidence" },
    );

    const now = new Date();
    const evidence: Record<string, PackageEvidence | null> = {};
    const profiles: Record<string, PackagePerformanceProfile> = {};

    for (const pkg of packages) {
      const plays = pkg.playLinks
        .map(({ play }) => {
          const stake = stakeFromStored(play.units, play.profitUnits);
          return {
            ...play,
            units: stake.units,
            profitUnits: stake.profitUnits,
          };
        })
        .filter(
          (play) =>
            isValidPublicStake(play.units) && !hasQaNoteMarker(play.notes),
        );
      const parlays = pkg.parlayLinks.map(({ parlay }) => {
        const stake = stakeFromStored(parlay.units, parlay.profitUnits);
        return {
          ...parlay,
          units: stake.units,
          profitUnits: stake.profitUnits,
        };
      });
      evidence[pkg.id] = summarizePackagePositions([...plays, ...parlays]);
      if (!withCharts) continue;

      const sports = [...new Set(plays.map((play) => play.sport))].sort();
      profiles[pkg.id] = {
        chartSeries: buildProfileChartSeries(plays, now),
        chartSeriesBySport: Object.fromEntries(
          sports.map((sport) => [
            sport,
            buildProfileChartSeries(
              plays.filter((play) => play.sport === sport),
              now,
            ),
          ]),
        ),
        sports,
      };
    }

    return { evidence, profiles, failed: false };
  } catch (error) {
    console.error("[getPackagePerformanceEvidence] unavailable:", error);
    return { evidence: {}, profiles: {}, failed: true };
  }
}
