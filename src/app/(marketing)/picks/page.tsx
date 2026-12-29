import { SclLogo } from "@/components/scl-logo";
import type { Metadata } from "next";
import { ReceiptText } from "lucide-react";

import { PublicPicksLedger } from "@/components/scl/public-picks-ledger";
import { EmptyState } from "@/components/scl/states";
import { VerificationLegend } from "@/components/scl/verification-legend";
import { getGradingHealth } from "@/lib/grading-health";
import { parsePublicPicksLedgerFilters } from "@/lib/public-picks-ledger";
import { getLeaderboardResult } from "@/lib/queries/leaderboard";
import { getCachedPublicRecentPickRows } from "@/lib/queries/plays";
import { joinPlaysToPublicPicks, publicFeedCappers } from "@/lib/public-picks";

export const metadata: Metadata = {
  alternates: { canonical: "/picks" },
  title: { absolute: "Latest picks · SCL" },
  description:
    "A chronological ledger of pick submissions, timestamped bet slips, and graded results.",
};

export const revalidate = 60;

export default async function PicksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filters = parsePublicPicksLedgerFilters(params);
  const now = new Date();
  // Keep this request's heavier reads sequential so concurrent Fluid Compute
  // requests retain capacity in the shared five-connection pool. All three are
  // cached for 60s, so a warm request makes no database round trip at all —
  // which is what took this page from ~2.3s to its shell time. Do not
  // parallelise these to chase the cold case; the pool is the reason.
  const board = await getLeaderboardResult();
  const gradingHealthy = await getGradingHealth();
  const feed = await getCachedPublicRecentPickRows(24, filters, now);
  const { cappers, unranked, failed: leaderboardFailed } = board;
  const picks = joinPlaysToPublicPicks(
    feed.plays,
    publicFeedCappers(cappers, unranked),
    now,
  );
  const failed = leaderboardFailed || feed.failed;
  const requestedReceipt = Array.isArray(params.receipt)
    ? params.receipt[0]
    : params.receipt;
  const initialReceiptId = picks.some((pick) => pick.id === requestedReceipt)
    ? requestedReceipt
    : null;

  return (
    <div
      className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6 sm:py-7 lg:px-8"
      data-visual-mode="proof"
      data-scl-verification="picks"
      data-data-status={failed ? "degraded" : "ok"}
      data-pick-count={picks.length}
    >
      <header className="border-border border-b pb-5 sm:pb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="scl-masthead w-full">
            <p className="scl-eyebrow text-[color:var(--scl-muted-label)]">
              <SclLogo className="mr-1 inline-block size-7 align-middle" />
              SCL Public Evidence Ledger
            </p>
            <h1 className="scl-page-title text-foreground mt-1">
              Latest picks
            </h1>
            <p className="text-muted-foreground mt-2 text-sm leading-relaxed sm:text-base">
              A chronological ledger of pick submissions, timestamped bet slips,
              and graded results.
            </p>
          </div>
        </div>
        <VerificationLegend className="mt-4" />
      </header>

      {!failed ? (
        <PublicPicksLedger
          key={`${filters.window}:${filters.sport}:${filters.status}:${initialReceiptId ?? "closed"}`}
          picks={picks}
          initialFilters={filters}
          initialReceiptId={initialReceiptId}
          gradingHealthy={gradingHealthy}
        />
      ) : (
        <EmptyState
          className="mt-6"
          icon={ReceiptText}
          // Replaces the ledger directly under the page h1 — h3 skips a level.
          headingLevel="h2"
          title="Couldn't load public picks"
          description="Recent tracked submissions are temporarily unavailable. Please try again shortly."
        />
      )}
    </div>
  );
}
