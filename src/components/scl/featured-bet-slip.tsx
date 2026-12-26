import Link from "next/link";
import { Receipt } from "lucide-react";

import { LeagueRef, TeamRef } from "@/components/scl/entity-marks";
import { ProofReceipt } from "@/components/scl/proof-receipt";
import { EmptyState } from "@/components/scl/states";
import { formatOdds, formatUnits } from "@/lib/format";
import { profitUnitsForOutcome } from "@/lib/odds";
import {
  matchupLabel,
  pickContextLabel,
  pickEventDate,
  selectionWithMarket,
} from "@/lib/pick-identity";
import { deriveProofReceiptState } from "@/lib/proof-receipt";
import {
  FEATURED_WIN_WINDOW_HOURS,
  type FeaturedGradedPlay,
  type FeaturedPlayBasis,
} from "@/lib/queries/home-live";
import { isVerifiedTier } from "@/lib/verification";
import { cn } from "@/lib/utils";

const SUBTITLE: Record<FeaturedPlayBasis, string> = {
  "biggest-win": `The biggest unit win graded in the last ${FEATURED_WIN_WINDOW_HOURS} hours.`,
  latest: `No win graded in the last ${FEATURED_WIN_WINDOW_HOURS} hours — the most recent graded pick.`,
};

/**
 * Homepage Featured Bet Slip — warm expanded-paper artifact showing the
 * biggest unit win of the last 24 hours. Pink verification stamp stays
 * dominant over settlement result.
 */
export function FeaturedBetSlip({
  play,
  basis,
  failed = false,
  hideHeader = false,
  className,
}: {
  play: FeaturedGradedPlay | null;
  /** Why this play was chosen; the subtitle never overclaims. */
  basis: FeaturedPlayBasis;
  failed?: boolean;
  /** When true, hide the section header (legacy collage prop — unused on home). */
  hideHeader?: boolean;
  className?: string;
}) {
  return (
    <section
      className={cn("space-y-3 sm:space-y-5", className)}
      aria-label="Featured bet slip"
    >
      {hideHeader ? null : (
        <div className="flex flex-wrap items-end justify-between gap-2.5 sm:gap-4">
          <div className="scl-section-mark min-w-0">
            <h2 className="scl-display text-[1.25rem] leading-7 font-semibold tracking-[0.02em] normal-case sm:text-[1.375rem]">
              Featured bet slip
            </h2>
            <p className="text-muted-foreground mt-1 text-xs leading-snug sm:mt-1.5 sm:text-sm sm:leading-relaxed">
              {SUBTITLE[basis]}
            </p>
          </div>
          {play ? (
            <Link
              href={`/cappers/${play.handle}`}
              className="scl-link inline-flex min-h-11 items-center gap-1 text-sm font-medium"
            >
              View all proof receipts
              <span aria-hidden>→</span>
            </Link>
          ) : null}
        </div>
      )}

      {!play ? (
        <div className="scl-proof-paper scl-elevated bg-card rounded-[var(--scl-radius-receipt)] border-2 border-[color:var(--border)]">
          <EmptyState
            className="rounded-[var(--scl-radius-receipt)] border-0 bg-transparent py-5 shadow-none sm:py-6"
            icon={Receipt}
            title={
              failed
                ? "Couldn't load featured bet slip"
                : "No graded bet slips yet"
            }
            description={
              failed
                ? "Try again shortly."
                : "A bet slip appears here after an odds-verified pick is graded."
            }
          />
        </div>
      ) : (
        <FeaturedBetSlipBody play={play} />
      )}
    </section>
  );
}

function FeaturedBetSlipBody({ play }: { play: FeaturedGradedPlay }) {
  const state = deriveProofReceiptState({
    outcome: play.outcome,
    eventStartsAt: play.eventStartsAt,
    verificationTier: play.verificationTier,
  });
  const computedResult = profitUnitsForOutcome(
    play.outcome,
    play.oddsAmerican,
    play.units,
  );
  const resultUnits =
    play.profitUnits != null
      ? formatUnits(play.profitUnits)
      : computedResult != null
        ? formatUnits(computedResult)
        : "—";
  const eventContext =
    matchupLabel(play) ??
    pickContextLabel({
      sport: play.sport,
      league: play.league,
      market: play.market,
    });
  const boardVerified = isVerifiedTier(play.verificationTier);

  return (
    <ProofReceipt
      selectionTitle={selectionWithMarket(play)}
      leadingMark={
        <TeamRef name={play.side} sport={play.sport} size="md" knownOnly />
      }
      eventLine={
        <span className="inline-flex flex-wrap items-center gap-1.5 tracking-normal normal-case">
          <LeagueRef sport={play.sport} />
          {eventContext ? (
            <span className="scl-data tracking-[0.06em] uppercase">
              {eventContext}
            </span>
          ) : null}
        </span>
      }
      legs={1}
      odds={formatOdds(play.oddsAmerican)}
      stake={formatUnits(play.units, true, false)}
      toWin={resultUnits}
      capturedAt={play.createdAt.toISOString()}
      book={play.book}
      state={state}
      density="expanded-paper"
      verificationDominant
      boardVerified={boardVerified}
      closingOddsAmerican={play.closingOddsAmerican ?? null}
      clvPts={play.clvPts ?? null}
      evidenceId={play.id}
      eventStartsAt={pickEventDate(play)}
      analysis={play.notesPublic === false ? null : play.notes}
      footerAction={
        <Link
          href={`/cappers/${play.handle}`}
          className="scl-link inline-flex min-h-11 items-center text-xs font-semibold"
        >
          View @{play.handle} record
        </Link>
      }
    />
  );
}
