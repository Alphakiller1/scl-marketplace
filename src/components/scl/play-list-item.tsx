"use client";

import { useState } from "react";
import type { GradeRequestType } from "@prisma/client";
import { ChevronDown } from "lucide-react";

import { SportTag, StatusBadge } from "@/components/scl/badges";
import { BookMark } from "@/components/scl/book-mark";
import { GradeRequestButtons } from "@/components/scl/grade-request-buttons";
import { PlayerHeadshot } from "@/components/scl/player-headshot";
import { StatValue } from "@/components/scl/stat-value";
import { VerifiedBadge } from "@/components/scl/verified-badge";
import { TeamMark } from "@/components/scl/team-mark";
import { LeagueRef, TeamRef } from "@/components/scl/entity-marks";
import { ProofReceipt } from "@/components/scl/proof-receipt";
import { extractPlayerName, toHeadshotLeague } from "@/lib/player-headshots";
import { oddsSourceBoardLabel } from "@/lib/books";
import { UNIT_MIN } from "@/lib/constants";
import { formatOdds, formatUnits, signTone } from "@/lib/format";
import { deriveLifecycle } from "@/lib/lifecycle";
import { profitUnitsForOutcome } from "@/lib/odds";
import {
  matchupLabel,
  pickContextLabel,
  pickEventDate,
  selectionWithMarket,
  teamIdentityFromSide,
} from "@/lib/pick-identity";
import type { ProofReceiptState } from "@/lib/proof-receipt";
import type { ParlayView, PlayView } from "@/lib/queries/plays";
import { cn } from "@/lib/utils";
import { isVerifiedTier } from "@/lib/verification";

const GAME_DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
});

/** Short game date for a slip row — null when there is nothing honest to show. */
function formatGameDate(value: Date | string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : GAME_DATE_FORMAT.format(date);
}

function receiptState(
  outcome: PlayView["outcome"],
  eventStartsAt: Date | null,
  verified: boolean,
): ProofReceiptState {
  if (outcome === "WIN") return "won";
  if (outcome === "LOSS") return "loss";
  if (outcome === "PUSH") return "push";
  if (outcome === "VOID") return "void";
  const lifecycle = deriveLifecycle({ outcome, eventStartsAt });
  if (lifecycle === "live") return "live";
  if (lifecycle === "awaiting-grade") return "awaiting-grade";
  return verified ? "captured" : "pending";
}

export function PlayListItem({
  play,
  dashboard = false,
  openRequests,
}: {
  play: PlayView;
  /**
   * Capper dashboard — always show notes; surface invalid-stake badge; offer
   * Request Regrade / Request Injury Protection on graded picks.
   */
  dashboard?: boolean;
  /** Request types still open on this pick (dashboard only). */
  openRequests?: readonly GradeRequestType[];
}) {
  const [open, setOpen] = useState(false);
  const hasResult = play.profitUnits != null;
  const team = teamIdentityFromSide(play.side, play.sport);
  const context = pickContextLabel({
    sport: play.sport,
    league: play.league,
    market: play.market,
  });
  const source = oddsSourceBoardLabel(play.book);
  const invalidStake = dashboard && play.units < UNIT_MIN;
  const showNotes = dashboard || play.notesPublic !== false ? play.notes : null;
  const matchup = matchupLabel(play);
  // The game date belongs on the collapsed row, not only inside the expanded
  // receipt: a capper scanning their slip list needs to tell one Under 9 from
  // another without opening every card.
  const gameDate = formatGameDate(pickEventDate(play));

  return (
    <div className="border-border bg-card focus-within:border-border-strong hover:border-border-strong overflow-hidden rounded-xl border p-3.5 transition-colors sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SportTag sport={play.sport} />
          {context ? (
            <span className="text-muted-foreground truncate text-xs">
              {context}
            </span>
          ) : null}
          {gameDate ? (
            <span className="scl-data text-muted-foreground shrink-0 text-xs tabular-nums">
              {gameDate}
            </span>
          ) : null}
          <VerifiedBadge tier={play.verificationTier} />
          {invalidStake ? (
            <span className="text-muted-foreground border-border rounded-md border px-1.5 py-0.5 text-[0.65rem] font-medium tracking-wide uppercase">
              Invalid stake
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <StatusBadge
            status={deriveLifecycle({
              outcome: play.outcome,
              eventStartsAt: play.eventStartsAt,
            })}
          />
          <button
            type="button"
            className="focus-visible:ring-ring hover:bg-surface-2 inline-flex size-11 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
            aria-expanded={open}
            aria-controls={`owner-receipt-${play.id}`}
            aria-label={`${open ? "Close" : "View"} bet slip for ${selectionWithMarket(play)}`}
            onClick={() => setOpen((value) => !value)}
          >
            <ChevronDown
              className={cn(
                "size-4 transition-transform",
                open && "rotate-180",
              )}
              aria-hidden
            />
          </button>
        </div>
      </div>
      <div className="mt-2 flex min-w-0 items-start gap-2.5">
        {play.market === "Player Prop" ? (
          <PlayerHeadshot
            selection={play.selection}
            league={toHeadshotLeague(play.sport)}
            size={30}
            className="mt-0.5"
          />
        ) : team ? (
          <TeamMark team={team} size="sm" className="mt-0.5" />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="font-semibold break-words">
            {selectionWithMarket(play)}
          </p>
          {/*
            The selection alone is not the pick. "Over 8.5" and a player prop
            name no game, so a record row has to carry the fixture or it cannot
            be read back by the capper, let alone by anyone judging the record.
          */}
          {matchup ? (
            <p className="text-muted-foreground mt-0.5 truncate text-xs">
              {matchup}
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <StatValue tone="text" className="font-semibold">
            {formatOdds(play.oddsAmerican)}
          </StatValue>
          <StatValue tone="data">
            {formatUnits(play.units, true, false)}
          </StatValue>
          <span className="scl-data text-muted-foreground inline-flex items-center gap-1 tracking-[0.06em] uppercase">
            {play.book ? <BookMark bookKey={play.book} size={16} /> : null}
            {source}
          </span>
        </div>
        {hasResult ? (
          <StatValue
            tone={signTone(play.profitUnits ?? 0) === "pos" ? "win" : "loss"}
            className="text-sm font-bold"
          >
            {formatUnits(play.profitUnits ?? 0)}
          </StatValue>
        ) : null}
      </div>
      {showNotes ? (
        <p className="text-muted-foreground mt-2 line-clamp-3 text-xs leading-relaxed">
          {showNotes}
        </p>
      ) : null}
      {dashboard ? (
        <GradeRequestButtons
          kind="straight"
          id={play.id}
          outcome={play.outcome}
          openRequests={openRequests}
          pickLabel={selectionWithMarket(play)}
        />
      ) : null}
      {open ? (
        <div
          id={`owner-receipt-${play.id}`}
          className="border-border mt-3 border-t pt-4"
        >
          <p className="text-muted-foreground mb-3 text-xs">
            4:5 social-ready proof receipt — screenshot or save this card to
            share your verified record.
          </p>
          <ProofReceipt
            selectionTitle={selectionWithMarket(play)}
            leadingMark={
              <TeamRef
                name={play.side}
                sport={play.sport}
                size="md"
                knownOnly
              />
            }
            eventLine={
              <span className="inline-flex flex-wrap items-center gap-1.5 tracking-normal normal-case">
                <LeagueRef sport={play.sport} league={play.league} />
                {(matchup ?? context) ? (
                  <span className="scl-data tracking-[0.06em] uppercase">
                    {matchup ?? context}
                  </span>
                ) : null}
              </span>
            }
            odds={formatOdds(play.oddsAmerican)}
            stake={formatUnits(play.units, true, false)}
            toWin={(() => {
              const value =
                play.profitUnits ??
                profitUnitsForOutcome("WIN", play.oddsAmerican, play.units);
              return value == null ? "—" : formatUnits(value, true, hasResult);
            })()}
            capturedAt={play.createdAt.toISOString()}
            book={play.book}
            state={receiptState(
              play.outcome,
              play.eventStartsAt,
              isVerifiedTier(play.verificationTier),
            )}
            density="share-image"
            verificationDominant
            boardVerified={isVerifiedTier(play.verificationTier)}
            closingOddsAmerican={play.closingOddsAmerican ?? null}
            clvPts={play.clvPts ?? null}
            evidenceId={play.id}
            eventStartsAt={pickEventDate(play)}
            analysis={showNotes}
            className="mx-auto"
          />
        </div>
      ) : null}
    </div>
  );
}

/** A parlay as one record row: leg list + combined odds, stake, and settled result. */
/**
 * A leg as it reads on the shared receipt.
 *
 * Only legs that cannot name their own game get the fixture appended: a
 * moneyline already reads "Milwaukee Brewers", while "Over 5.5" says nothing at
 * all — which is what made a shared parlay unreadable to the person receiving
 * it. Qualifying every leg would half again the length of an eight-leg card to
 * repeat what the selection already says.
 */
function legTitle(leg: ParlayView["legs"][number]): string {
  const selection = selectionWithMarket(leg);
  if (teamIdentityFromSide(leg.side, leg.sport)) return selection;
  const matchup = matchupLabel(leg);
  return matchup ? `${selection} (${matchup})` : selection;
}

export function ParlayListItem({
  parlay,
  dashboard = false,
  openRequests,
}: {
  parlay: ParlayView;
  /** Capper dashboard — offer Request Regrade / Injury Protection when graded. */
  dashboard?: boolean;
  /** Request types still open on this ticket (dashboard only). */
  openRequests?: readonly GradeRequestType[];
}) {
  const [open, setOpen] = useState(false);
  const hasResult = parlay.profitUnits != null;
  // A parlay is dated by its earliest leg, which is what ParlayView carries.
  const parlayDate = formatGameDate(pickEventDate(parlay));
  const legBooks = [
    ...new Set(
      parlay.legs.map((l) => l.book).filter((b): b is string => Boolean(b)),
    ),
  ];
  const source =
    legBooks.length === 1
      ? oddsSourceBoardLabel(legBooks[0]!)
      : legBooks.length > 1
        ? oddsSourceBoardLabel("Mixed Books")
        : oddsSourceBoardLabel(null);

  return (
    <div className="border-border bg-card focus-within:border-border-strong hover:border-border-strong overflow-hidden rounded-xl border p-3.5 transition-colors sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="bg-surface-2 text-muted-foreground rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold tracking-wide uppercase">
            {parlay.legs.length}-Leg Parlay
          </span>
          {parlayDate ? (
            <span className="scl-data text-muted-foreground shrink-0 text-xs tabular-nums">
              {parlayDate}
            </span>
          ) : null}
          <VerifiedBadge tier={parlay.verificationTier} />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <StatusBadge
            status={deriveLifecycle({
              outcome: parlay.outcome,
              eventStartsAt: parlay.eventStartsAt,
            })}
          />
          <button
            type="button"
            className="focus-visible:ring-ring hover:bg-surface-2 inline-flex size-11 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
            aria-expanded={open}
            aria-controls={`owner-receipt-${parlay.id}`}
            aria-label={`${open ? "Close" : "View"} ${parlay.legs.length}-leg parlay bet slip`}
            onClick={() => setOpen((value) => !value)}
          >
            <ChevronDown
              className={cn(
                "size-4 transition-transform",
                open && "rotate-180",
              )}
              aria-hidden
            />
          </button>
        </div>
      </div>
      <ul className="mt-2 space-y-1.5">
        {parlay.legs.map((leg) => {
          const team = teamIdentityFromSide(leg.side, leg.sport);
          const propPlayer =
            leg.market === "Player Prop"
              ? extractPlayerName(leg.selection)
              : null;
          return (
            <li key={leg.id} className="flex min-w-0 items-start gap-2.5">
              <SportTag sport={leg.sport} markOnly className="mt-0.5" />
              {propPlayer ? (
                <PlayerHeadshot
                  selection={leg.selection}
                  league={toHeadshotLeague(leg.sport)}
                  size={24}
                  className="mt-0.5"
                />
              ) : team ? (
                <TeamMark team={team} size="sm" className="mt-0.5" />
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words">
                  {selectionWithMarket(leg)}
                  <StatValue tone="data" className="ml-1.5">
                    {formatOdds(leg.oddsAmerican)}
                  </StatValue>
                </p>
                {/*
                  A moneyline leg names its own team, but "Over 5.5" does not,
                  and neither does a player prop. Cappers reading back a settled
                  parlay could not tell which game a total belonged to.
                */}
                {matchupLabel(leg) ? (
                  <p className="text-muted-foreground mt-0.5 truncate text-xs">
                    {matchupLabel(leg)}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="border-border mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {parlay.combinedOddsAmerican != null ? (
            <StatValue tone="pink" className="font-semibold">
              {formatOdds(parlay.combinedOddsAmerican)}
            </StatValue>
          ) : null}
          <StatValue tone="data">
            {formatUnits(parlay.units, true, false)}
          </StatValue>
          <span className="scl-data text-muted-foreground inline-flex items-center gap-1 tracking-[0.06em] uppercase">
            {legBooks.length === 1 ? (
              <BookMark bookKey={legBooks[0]!} size={16} />
            ) : null}
            {source}
          </span>
        </div>
        {hasResult ? (
          <StatValue
            tone={signTone(parlay.profitUnits ?? 0) === "pos" ? "win" : "loss"}
            className="text-sm font-bold"
          >
            {formatUnits(parlay.profitUnits ?? 0)}
          </StatValue>
        ) : null}
      </div>
      {dashboard ? (
        <GradeRequestButtons
          kind="parlay"
          id={parlay.id}
          outcome={parlay.outcome}
          openRequests={openRequests}
          pickLabel={`${parlay.legs.length}-leg parlay`}
        />
      ) : null}
      {open ? (
        <div
          id={`owner-receipt-${parlay.id}`}
          className="border-border mt-3 border-t pt-4"
        >
          <p className="text-muted-foreground mb-3 text-xs">
            4:5 social-ready proof receipt — screenshot or save this card to
            share your verified record.
          </p>
          <ProofReceipt
            selectionTitle={`${parlay.legs.length}-Leg Parlay\n${parlay.legs.map(legTitle).join(" · ")}`}
            eventLine={
              legBooks.length > 1
                ? "Legs captured from multiple sportsbooks"
                : "All legs captured from one sportsbook"
            }
            legs={parlay.legs.length}
            odds={
              parlay.combinedOddsAmerican == null
                ? "—"
                : formatOdds(parlay.combinedOddsAmerican)
            }
            stake={formatUnits(parlay.units, true, false)}
            toWin={
              parlay.profitUnits != null
                ? formatUnits(parlay.profitUnits, true, true)
                : parlay.combinedOddsAmerican == null
                  ? "—"
                  : (() => {
                      const value = profitUnitsForOutcome(
                        "WIN",
                        parlay.combinedOddsAmerican,
                        parlay.units,
                      );
                      return value == null
                        ? "—"
                        : formatUnits(value, true, false);
                    })()
            }
            capturedAt={parlay.createdAt.toISOString()}
            book={
              legBooks.length === 1
                ? legBooks[0]
                : legBooks.length > 1
                  ? "Mixed Books"
                  : null
            }
            state={receiptState(
              parlay.outcome,
              parlay.eventStartsAt,
              isVerifiedTier(parlay.verificationTier),
            )}
            density="share-image"
            verificationDominant
            boardVerified={isVerifiedTier(parlay.verificationTier)}
            evidenceId={parlay.id}
            eventStartsAt={parlay.eventStartsAt}
            className="mx-auto"
          />
        </div>
      ) : null}
    </div>
  );
}
