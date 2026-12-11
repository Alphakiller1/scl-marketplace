import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CapperProfileHeader } from "@/components/scl/capper-profile-header";
import { CapperProfileMeta } from "@/components/scl/capper-profile-meta";
import { CapperStorefront } from "@/components/scl/capper-storefront";
import { EvidenceBrief } from "@/components/scl/evidence-brief";
import { ProfileTopPackages } from "@/components/scl/profile-top-packages";
import { buildCapperHandleMetadata } from "@/lib/capper-profile-seo";
import { identityDisplayLinesFromCapper } from "@/lib/identity";
import { isProfilePerfWindow } from "@/lib/profile-performance-windows";
import type { ProfilePackageInsight } from "@/lib/package-register";
import { getCapperAccolades } from "@/lib/queries/capper-accolades";
import { getPublicCapperByHandle } from "@/lib/queries/capper";
import { getPackagePerformanceEvidence } from "@/lib/queries/package-performance";
import { getLivePackagesForCapper } from "@/lib/queries/store";
import { refreshWhopStorefrontIfStale } from "@/lib/whop-sync";
import { TrophyCase } from "@/components/scl/trophy-case";
import { awardsForCapper } from "@/lib/honors";
import { getAllHonors } from "@/lib/queries/honors";
import { getCapperSupermaxStats } from "@/lib/queries/supermax";
import { SupermaxSummary } from "@/components/scl/supermax-summary";

type ProfileParams = {
  params: Promise<{ handle: string }>;
  searchParams?: Promise<{ window?: string }>;
};

export const revalidate = 60;

export async function generateMetadata({
  params,
  searchParams,
}: ProfileParams): Promise<Metadata> {
  const { handle } = await params;
  return buildCapperHandleMetadata(handle, (await searchParams)?.window);
}

export default async function CapperProfilePage({
  params,
  searchParams,
}: ProfileParams) {
  const { handle } = await params;
  /**
   * A recap's caption links here with the window it was built from, so the
   * reader lands on the period the graphic claims rather than on this
   * capper's best-qualifying default. Anything unrecognised is ignored.
   */
  const requested = (await searchParams)?.window;
  const data = await getPublicCapperByHandle(handle);
  if (!data) notFound();

  const {
    capper,
    plays,
    playsError,
    avgClv,
    clvTracker,
    chartSeries,
    chartSeriesBySport,
    historyNextCursor,
    legacyBySport,
    windowStats,
    windowSportBreakdown,
    clvTrackerByWindow,
    defaultWindow,
  } = data;
  await refreshWhopStorefrontIfStale({ capperId: capper.id });
  // Keep one profile's heavier reads sequential so it does not consume the
  // entire shared Fluid Compute pool while other public requests are active.
  const packages = await getLivePackagesForCapper(capper.id);
  const honors = awardsForCapper(await getAllHonors(), capper.id);
  const supermaxStats = await getCapperSupermaxStats(capper.id);
  const accolades = await getCapperAccolades(capper.handle, capper.topSport);
  const profileCapper = { ...capper, trophies: accolades };
  const identity = identityDisplayLinesFromCapper(profileCapper);
  const packagePerformance = await getPackagePerformanceEvidence(
    packages.map((pkg) => pkg.id),
  );
  const rankedPackages = packages
    .map((pkg) => ({
      pkg,
      evidence: packagePerformance.evidence[pkg.id] ?? null,
    }))
    .sort(
      (a, b) =>
        (b.evidence?.units ?? Number.NEGATIVE_INFINITY) -
          (a.evidence?.units ?? Number.NEGATIVE_INFINITY) ||
        a.pkg.title.localeCompare(b.pkg.title),
    );
  const packageInsights: ProfilePackageInsight[] = rankedPackages.flatMap(
    ({ pkg, evidence }) => {
      const profile = packagePerformance.profiles[pkg.id];
      return profile
        ? [{ id: pkg.id, title: pkg.title, evidence, ...profile }]
        : [];
    },
  );

  return (
    <div className="min-w-0 pb-6 sm:pb-8" data-visual-mode="proof">
      <CapperProfileHeader capper={profileCapper} />

      <div className="mx-auto mt-3 max-w-[1400px] px-4 sm:mt-5 sm:px-6 lg:px-8">
        <TrophyCase awards={honors} />
        <ProfileTopPackages
          packages={rankedPackages.slice(0, 3)}
          totalCount={rankedPackages.length}
        />
        <EvidenceBrief
          // Route params change without remounting, so without this a reader
          // moving between profiles keeps the previous capper's scope instead
          // of landing on this one's best qualifying period.
          key={capper.handle}
          capper={profileCapper}
          plays={plays}
          playsError={playsError}
          avgClv={avgClv}
          clvTracker={clvTracker}
          chartSeries={chartSeries}
          chartSeriesBySport={chartSeriesBySport}
          packageInsights={packageInsights}
          legacyBySport={legacyBySport}
          windowStats={windowStats}
          windowSportBreakdown={windowSportBreakdown}
          clvTrackerByWindow={clvTrackerByWindow}
          defaultWindow={
            isProfilePerfWindow(requested) ? requested : defaultWindow
          }
          historyNextCursor={historyNextCursor}
          emptyName={identity.primary}
        />
        <CapperProfileMeta capper={profileCapper} />
        <SupermaxSummary stats={supermaxStats} />
        <div className="border-border mt-8 border-t pt-6 sm:mt-10 sm:pt-8">
          <CapperStorefront
            className="mt-0"
            storefront={capper.storefront}
            capperName={identity.primary}
            packages={packages}
          />
        </div>
      </div>
      <div className="h-16" aria-hidden />
    </div>
  );
}
