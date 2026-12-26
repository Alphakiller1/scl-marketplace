"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  Layers,
  ListChecks,
  LockKeyhole,
  ReceiptText,
} from "lucide-react";

import { CumulativeUnitsChart } from "@/components/scl/cumulative-units-chart";
import { ClvTrackerPanel } from "@/components/scl/clv-tracker-panel";
import { LeagueRef, TeamRef } from "@/components/scl/entity-marks";
import { LegacySportBreakdown } from "@/components/scl/legacy-sport-breakdown";
import { PlayerHeadshot } from "@/components/scl/player-headshot";
import { BettingTitle } from "@/components/scl/betting-title";
import { ProofReceipt } from "@/components/scl/proof-receipt";
import { ProvisionalRecordHelp } from "@/components/scl/provisional-record-help";
import {
  RecordStat,
  RoiStat,
  StatBlock,
  UnitStat,
  WinRateStat,
} from "@/components/scl/stat";
import { EmptyState } from "@/components/scl/states";
import { loadPublicProfileHistory } from "@/app/actions/public-profile-history";
import { summarizeClvTracker, type ClvTrackerSummary } from "@/lib/clv-tracker";
import { asDate, formatOdds, formatUnitDelta, formatUnits } from "@/lib/format";
import { SPORTS } from "@/lib/constants";
import type { LegacySportRecordView } from "@/lib/legacy-sport-records";
import type { CapperSummary } from "@/lib/mock";
import type {
  PackageEvidence,
  ProfilePackageInsight,
} from "@/lib/package-register";
import { profitUnitsForOutcome } from "@/lib/odds";
import {
  matchupLabel,
  pickContextLabel,
  pickEventDate,
  propMarketDisplayLabel,
  selectionWithMarket,
} from "@/lib/pick-identity";
import { perfScale, perfToneClass } from "@/lib/perf-scale";
import { toHeadshotLeague } from "@/lib/player-headshots";
import {
  buildProfileChartSeries,
  type ProfileChartSeries,
} from "@/lib/profile-chart-window";
import {
  PROFILE_PERF_VISIBLE_WINDOWS,
  profilePerfWindowLabel,
  type ProfilePerfWindow,
  type ProfileWindowStats,
} from "@/lib/profile-performance-windows";
import {
  deriveProofReceiptState,
  formatClvPts,
  type ProofReceiptDensity,
} from "@/lib/proof-receipt";
import { PARLAY_MARKET_LABEL } from "@/lib/parlay-record";
import type { PlayView } from "@/lib/queries/plays";
import { isValidPublicStake } from "@/lib/public-eligibility";
import { isProvisional } from "@/lib/sample";
import { isVerifiedTier } from "@/lib/verification";
import { cn } from "@/lib/utils";

/** A parlay may carry no combined price; never render that as +0. */
function isParlayEntry(play: PlayView): boolean {
  return (play.parlayLegs?.length ?? 0) > 0;
}

function displayOdds(play: PlayView): string {
  if (isParlayEntry(play) && !play.oddsAmerican) return "—";
  return formatOdds(play.oddsAmerican);
}

function playToProofReceipt(
  play: PlayView,
  density: ProofReceiptDensity,
): ReactNode {
  // Public receipts must never show 0U / sub-minimum stakes (data error).
  if (!isValidPublicStake(play.units)) return null;
  if (play.isEmbargoed) {
    return (
      <div className="border-border bg-surface-2/40 flex min-h-40 flex-col items-center justify-center border-y px-5 py-8 text-center">
        <LockKeyhole
          className="size-5 text-[color:var(--scl-blue)]"
          aria-hidden
        />
        <p className="scl-display text-foreground mt-3 font-semibold">
          Paid selection temporarily hidden
        </p>
        <p className="text-muted-foreground mt-1 max-w-md text-sm leading-relaxed">
          {play.market === PARLAY_MARKET_LABEL
            ? "The complete parlay and receipt publish 90 minutes after the last leg is scheduled to start."
            : "The complete pick and receipt publish 90 minutes after the scheduled event start."}
        </p>
      </div>
    );
  }
  const state = deriveProofReceiptState({
    outcome: play.outcome,
    eventStartsAt: play.eventStartsAt,
    verificationTier: play.verificationTier,
  });
  const settled = play.outcome !== "PENDING";
  const receiptUnits =
    play.profitUnits ??
    profitUnitsForOutcome(
      settled ? play.outcome : "WIN",
      play.oddsAmerican,
      play.units,
    );
  const toWin =
    receiptUnits == null
      ? "—"
      : settled
        ? formatUnitDelta(receiptUnits)
        : formatUnits(receiptUnits, true, false);
  // Matchup first, market label only when the fixture was never recorded.
  const eventContext =
    matchupLabel(play) ??
    pickContextLabel({
      sport: play.sport,
      league: play.league,
      market: play.market,
    });
  const parlayLegs = play.parlayLegs ?? [];
  const isParlay = parlayLegs.length > 0;
  const receipt = (
    <ProofReceipt
      key={`${play.id}-${density}`}
      selectionTitle={selectionWithMarket(play)}
      leadingMark={
        isParlay ? (
          <Layers className="size-5 text-[color:var(--scl-blue)]" aria-hidden />
        ) : play.market === "Player Prop" ? (
          <PlayerHeadshot
            selection={play.selection}
            league={toHeadshotLeague(play.sport)}
            size={26}
          />
        ) : (
          <TeamRef name={play.side} sport={play.sport} size="md" knownOnly />
        )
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
      legs={isParlay ? parlayLegs.length : 1}
      odds={displayOdds(play)}
      stake={formatUnits(play.units, true, false)}
      toWin={toWin}
      capturedAt={asDate(play.createdAt)?.toISOString() ?? null}
      book={play.book}
      state={state}
      density={density}
      verificationDominant={density === "expanded-paper"}
      boardVerified={isVerifiedTier(play.verificationTier)}
      closingOddsAmerican={play.closingOddsAmerican ?? null}
      clvPts={play.clvPts ?? null}
      evidenceId={play.id}
      eventStartsAt={pickEventDate(play)}
      analysis={play.notesPublic === false ? null : play.notes}
    />
  );
  if (!isParlay) return receipt;
  return (
    <div className="space-y-3">
      {receipt}
      <ol className="border-border bg-surface-2/40 divide-border divide-y rounded-md border text-xs">
        {parlayLegs.map((leg, index) => (
          <li
            key={leg.id}
            className="flex items-baseline justify-between gap-3 px-3 py-2"
          >
            <span className="min-w-0">
              <span className="scl-data text-muted-foreground mr-2 tabular-nums">
                {index + 1}.
              </span>
              <span className="text-foreground font-medium">
                <BettingTitle text={selectionWithMarket(leg)} />
              </span>
              {/*
                The market alone ("Total") does not say which game. A public
                record has to be readable by someone who was not there when the
                pick was made, so the fixture rides with every leg.
              */}
              <span className="text-muted-foreground mt-0.5 block text-[0.65rem]">
                {[
                  // A prop leg already names its stat in the line above.
                  propMarketDisplayLabel(leg.market) ? null : leg.market,
                  matchupLabel(leg),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <span className="scl-data text-muted-foreground shrink-0 tabular-nums">
              {formatOdds(leg.oddsAmerican)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Capper profile evidence summary, performance trend, and expandable pick
 * history. Package offers remain a downstream full-width page section.
 */
export function EvidenceBrief({
  capper,
  plays,
  playsError,
  avgClv,
  clvTracker: clvTrackerProp,
  chartSeries: chartSeriesProp,
  chartSeriesBySport = {},
  packageInsights = [],
  legacyBySport = [],
  windowStats,
  windowSportBreakdown,
  clvTrackerByWindow,
  defaultWindow = "all",
  historyNextCursor,
  emptyName,
  className,
}: {
  capper: CapperSummary;
  plays: PlayView[];
  playsError?: boolean;
  avgClv?: number | null;
  clvTracker?: ClvTrackerSummary;
  chartSeries?: ProfileChartSeries;
  chartSeriesBySport?: Record<string, ProfileChartSeries>;
  packageInsights?: ProfilePackageInsight[];
  /** Per-sport all-time legacy totals (full-record view only). */
  legacyBySport?: LegacySportRecordView[];
  /** Record / win% / ROI / units / sample / CLV for every scope. */
  windowStats?: Record<ProfilePerfWindow, ProfileWindowStats>;
  /** Sport breakdown per scope. */
  windowSportBreakdown?: Record<ProfilePerfWindow, LegacySportRecordView[]>;
  /** CLV distribution per scope. */
  clvTrackerByWindow?: Record<ProfilePerfWindow, ClvTrackerSummary>;
  /** Scope the section opens on - best qualifying form. */
  defaultWindow?: ProfilePerfWindow;
  historyNextCursor?: string | null;
  emptyName: string;
  className?: string;
}) {
  const eligiblePlays = useMemo(
    () => plays.filter((play) => isValidPublicStake(play.units)),
    [plays],
  );

  const clvTracker = useMemo(() => {
    if (clvTrackerProp) return clvTrackerProp;
    const fromPlays = eligiblePlays
      .map((p) => p.clvPts)
      .filter((v): v is number => v != null && Number.isFinite(v));
    return summarizeClvTracker(fromPlays);
  }, [clvTrackerProp, eligiblePlays]);

  const displayAvgClv = clvTracker.avgClv ?? avgClv ?? null;
  // Package filtering is off until the capper opt-in flow exists: every offer
  // shared one unattributed record, so the selector only ever redrew the same
  // numbers under a different label. `packageInsights` still arrives from the
  // profile query so restoring the control is a UI change alone.
  const selectedPackageId = "all";
  const [chartSport, setChartSport] = useState("ALL");
  // One scope drives the whole section: metric row, sport breakdown and chart.
  const [perfWindow, setPerfWindow] =
    useState<ProfilePerfWindow>(defaultWindow);

  const chartSeries = useMemo(
    () =>
      chartSeriesProp ??
      buildProfileChartSeries(eligiblePlays, new Date(), 120, {
        // All Time only; sport filters stay receipt-only (see builder).
        allUnits:
          selectedPackageId === "all" ? (capper.legacyBaselineUnits ?? 0) : 0,
      }),
    [
      chartSeriesProp,
      eligiblePlays,
      selectedPackageId,
      capper.legacyBaselineUnits,
    ],
  );
  const activePackage = packageInsights.find(
    (pkg) => pkg.id === selectedPackageId,
  );
  const scopedStats = activePackage
    ? null
    : (windowStats?.[perfWindow] ?? null);
  // Every sport the record covers in this scope, including sports whose
  // results were carried over from the previous platform. Listing only the
  // sports with SCL receipts meant the By sport table showed four sports
  // while the chart filter offered one.
  const scopedCarriedSports =
    windowSportBreakdown?.[perfWindow] ??
    (perfWindow === "all" ? legacyBySport : []);
  const availableSports = activePackage
    ? activePackage.sports
    : [
        ...new Set([
          ...(scopedStats
            ? scopedStats.bySport.map((row) => row.sport)
            : Object.keys(chartSeriesBySport)),
          ...scopedCarriedSports.map((row) => row.sport),
        ]),
      ].sort();
  const effectiveSport = availableSports.includes(chartSport)
    ? chartSport
    : "ALL";
  // A carried-over sport has a record but no receipts: chart nothing rather
  // than falling back to the all-sports line under its label.
  const carriedOnlySport =
    !activePackage &&
    effectiveSport !== "ALL" &&
    !chartSeriesBySport[effectiveSport];
  const activeChartSeries = activePackage
    ? effectiveSport === "ALL"
      ? activePackage.chartSeries
      : (activePackage.chartSeriesBySport[effectiveSport] ??
        activePackage.chartSeries)
    : effectiveSport === "ALL"
      ? chartSeries
      : (chartSeriesBySport[effectiveSport] ?? chartSeries);
  // Never index straight into the series: a payload built before a scope
  // existed would throw here, and a crashed subtree still returns HTTP 200.
  const cumulative = activeChartSeries[perfWindow] ??
    chartSeries[perfWindow] ?? { points: [], gradedCount: 0 };
  const activeMetrics = evidenceMetrics(
    capper,
    activePackage ? activePackage.evidence : undefined,
    scopedStats,
  );
  const scopedAvgClv = scopedStats ? scopedStats.avgClv : displayAvgClv;
  const scopedClvScale = perfScale("clv", scopedAvgClv, {
    gradedCount: scopedStats
      ? scopedStats.clvSampleCount
      : clvTracker.snapshotCount,
  });
  const scopedClvTracker = clvTrackerByWindow?.[perfWindow] ?? clvTracker;
  const sportFilterLabel =
    effectiveSport === "ALL"
      ? "All sports"
      : (SPORTS.find((entry) => entry.key === effectiveSport)?.label ??
        effectiveSport);
  const scopedSportRecords = scopedCarriedSports;
  const historyLedgerKey = `${capper.handle}:${historyNextCursor ?? "end"}:${eligiblePlays
    .map(
      (play) =>
        `${play.id}:${play.outcome}:${play.profitUnits ?? "open"}:${play.createdAt.getTime()}`,
    )
    .join(",")}`;

  const evidenceRecord = (
    <section className="border-border min-w-0 border-y py-3 sm:py-4 lg:pr-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="scl-display text-[1.375rem] leading-[1.625rem] font-semibold [overflow-wrap:anywhere]">
          Evidence brief
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {isProvisional(activeMetrics.graded) ? (
            <ProvisionalRecordHelp iconOnly />
          ) : null}
        </div>
      </div>
      <div className="mt-3">
        <MetricRow
          metrics={activeMetrics}
          avgClv={activePackage ? null : scopedAvgClv}
          clvScale={scopedClvScale}
        />
      </div>
    </section>
  );

  return (
    <div className={cn("space-y-5 sm:space-y-6", className)}>
      <div data-profile-evidence-grid className="space-y-5 sm:space-y-6">
        {!activePackage && windowStats ? (
          <PerformanceScopeBar
            active={perfWindow}
            onSelect={setPerfWindow}
            graded={activeMetrics.graded}
          />
        ) : null}
        {evidenceRecord}
        {!activePackage && scopedSportRecords.length > 0 ? (
          <LegacySportBreakdown
            records={scopedSportRecords}
            scopeLabel={
              scopedStats ? profilePerfWindowLabel(perfWindow) : undefined
            }
          />
        ) : null}
        <section
          data-profile-performance-trend
          aria-label="Performance trend"
          className="border-border min-w-0 space-y-3 border-b pb-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="scl-display text-base font-bold tracking-[0.04em]">
                Performance trend
              </h2>
              <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
                {activePackage
                  ? `Cumulative units — receipts assigned to ${activePackage.title}.`
                  : `Cumulative units — ${profilePerfWindowLabel(perfWindow)} · ${sportFilterLabel}.${
                      cumulative.carriedUnits
                        ? ` Opens at zero; ${formatUnits(cumulative.carriedUnits)} carried over from the previous platform.`
                        : ""
                    }`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {availableSports.length > 0 ? (
                <label>
                  <span className="sr-only">Chart sport</span>
                  <select
                    value={effectiveSport}
                    onChange={(event) => setChartSport(event.target.value)}
                    className="border-input bg-background min-h-11 rounded-md border px-3 text-xs font-semibold"
                  >
                    <option value="ALL">All sports</option>
                    {availableSports.map((sport) => (
                      <option key={sport} value={sport}>
                        {SPORTS.find((entry) => entry.key === sport)?.label ??
                          sport}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          </div>
          {carriedOnlySport ? (
            <div
              className="border-border bg-surface-2 flex min-h-[11rem] flex-col justify-center rounded-xl border px-4 py-6"
              role="status"
            >
              <p className="scl-eyebrow text-muted-foreground">
                Cumulative units
              </p>
              <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                No SCL-tracked receipts for {sportFilterLabel} in this scope.
                The record above is carried over from the previous platform,
                which exported totals only — there is no pick-by-pick history to
                chart.
              </p>
            </div>
          ) : (
            <CumulativeUnitsChart
              points={cumulative.points}
              gradedCount={cumulative.gradedCount}
              startsFromLegacyBalance={
                !activePackage &&
                effectiveSport === "ALL" &&
                (scopedStats
                  ? scopedStats.carriesLegacy
                  : perfWindow === "all" &&
                    (capper.legacyBaselineUnits ?? 0) !== 0)
              }
            />
          )}
          {!activePackage ? (
            <ClvTrackerPanel summary={scopedClvTracker} />
          ) : null}
        </section>
      </div>

      <section id="recent-picks" className="scroll-mt-20">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="scl-display text-base font-semibold tracking-[0.02em] normal-case">
              Pick history
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Select View to open the associated ticket in place.
            </p>
          </div>
        </div>

        {eligiblePlays.length || historyNextCursor ? (
          <ProofHistoryLedger
            key={historyLedgerKey}
            plays={eligiblePlays}
            handle={capper.handle}
            initialNextCursor={historyNextCursor ?? null}
          />
        ) : playsError ? (
          <EmptyState
            className="mt-4"
            icon={ListChecks}
            title="Couldn't load recent plays"
            description="We hit a snag loading this capper's plays. Please try again shortly."
          />
        ) : (
          <EmptyState
            className="mt-4"
            icon={ListChecks}
            title="No tracked plays yet"
            description={`${emptyName} hasn't posted any graded plays yet. Every new play will stay inspectable here — timestamps, lines, and results included.`}
          />
        )}
      </section>
    </div>
  );
}

const PROOF_HISTORY_PAGE_SIZE = 10;

function ProofHistoryLedger({
  plays,
  handle,
  initialNextCursor,
}: {
  plays: PlayView[];
  handle: string;
  initialNextCursor: string | null;
}) {
  const allInitial = useMemo(
    () => plays.filter((play) => isValidPublicStake(play.units)),
    [plays],
  );
  const initialRows = useMemo(
    () => allInitial.slice(0, PROOF_HISTORY_PAGE_SIZE),
    [allInitial],
  );
  const [shown, setShown] = useState(initialRows);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, startLoading] = useTransition();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const localRemaining = useMemo(
    () => allInitial.slice(shown.length),
    [allInitial, shown.length],
  );
  const canLoadMore = localRemaining.length > 0 || nextCursor != null;

  const loadMore = useCallback(() => {
    if (localRemaining.length > 0) {
      setShown((current) => [
        ...current,
        ...localRemaining.slice(0, PROOF_HISTORY_PAGE_SIZE),
      ]);
      return;
    }
    if (!nextCursor || isLoading) return;
    setLoadError(null);
    startLoading(async () => {
      try {
        const requestedCursor = nextCursor;
        const page = await loadPublicProfileHistory(handle, requestedCursor);
        setShown((current) => {
          const byId = new Map(current.map((play) => [play.id, play]));
          for (const play of page.plays) byId.set(play.id, play);
          return [...byId.values()];
        });
        setNextCursor(
          page.nextCursor === requestedCursor ? null : page.nextCursor,
        );
      } catch {
        setLoadError("Pick history could not load. Try again.");
      }
    });
  }, [handle, isLoading, localRemaining, nextCursor]);

  useEffect(() => {
    // A page can be entirely hidden QA receipts. Advance automatically until
    // public evidence is found or the bounded server cursor is exhausted.
    if (shown.length !== 0 || !nextCursor || isLoading || loadError) return;
    const timer = window.setTimeout(loadMore, 0);
    return () => window.clearTimeout(timer);
  }, [isLoading, loadError, loadMore, nextCursor, shown.length]);

  return (
    <div
      data-profile-history-ledger
      role="region"
      aria-label="Pick history table"
      tabIndex={0}
      className="focus-visible:ring-ring border-border mt-3 overflow-x-auto border-y focus-visible:ring-2 focus-visible:outline-none"
    >
      {/*
        Fixed layout only once every column shows (md+). Below that the hidden
        columns drop out of the grid, and an open ticket's colSpan re-adds them
        as empty auto columns that split the spare width with Pick — every pick
        in the history shrank to ~26px on a phone the moment a ticket opened.
        Auto layout gives empty columns nothing, so Pick keeps the room.
      */}
      <table className="w-full min-w-[17rem] table-auto text-left text-xs md:table-fixed">
        <caption className="sr-only">
          Full proof history. Select Ticket to open one canonical proof receipt.
        </caption>
        <thead className="text-muted-foreground border-border border-b text-[0.6rem] tracking-[0.08em] uppercase">
          <tr>
            <th className="w-20 py-2 pr-2 font-medium">Ticket</th>
            <th className="hidden w-[6.5rem] py-2 pr-2 font-medium sm:table-cell">
              Date
            </th>
            <th className="py-2 pr-2 font-medium">Pick</th>
            <th className="hidden w-40 py-2 pr-2 font-medium md:table-cell">
              Game
            </th>
            <th className="hidden w-16 py-2 pr-2 font-medium sm:table-cell">
              Line
            </th>
            <th className="hidden w-16 py-2 pr-2 font-medium md:table-cell">
              CLV
            </th>
            <th className="w-14 py-2 pr-2 font-medium">Result</th>
            <th className="w-16 py-2 pr-2 text-right font-medium">Units</th>
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {shown.map((play) => {
            const expanded = expandedId === play.id;
            const resultLabel = proofResultLabel(play);
            const resultClass = proofResultClass(play.outcome);
            const game =
              matchupLabel(play) ??
              pickContextLabel({
                sport: play.sport,
                league: play.league,
                market: play.market,
              });
            return (
              <Fragment key={play.id}>
                <tr>
                  <td className="py-1 pr-2 align-middle">
                    <button
                      type="button"
                      className="border-border bg-surface-2 text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 items-center gap-1 rounded-full border px-2 text-[0.65rem] font-semibold hover:border-[color:var(--scl-blue)] focus-visible:ring-2 focus-visible:outline-none"
                      aria-expanded={expanded}
                      aria-controls={`proof-history-${play.id}`}
                      aria-label={`${expanded ? "Close" : "Open"} ticket for ${selectionWithMarket(play)}`}
                      onClick={() => setExpandedId(expanded ? null : play.id)}
                    >
                      <ReceiptText className="size-3" aria-hidden />
                      <span>{expanded ? "Close" : "View"}</span>
                      <ChevronDown
                        className={cn(
                          "size-3 transition-transform duration-200 motion-reduce:transition-none",
                          expanded && "rotate-180",
                        )}
                        aria-hidden
                      />
                    </button>
                  </td>
                  <td className="text-muted-foreground scl-data hidden truncate py-2.5 pr-2 tabular-nums sm:table-cell">
                    {asDate(play.createdAt)?.toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    }) ?? "—"}
                  </td>
                  <td className="py-2.5 pr-2 font-medium">
                    <span className="flex min-w-0 items-center gap-2">
                      {play.market === "Player Prop" ? (
                        <PlayerHeadshot
                          selection={play.selection}
                          league={toHeadshotLeague(play.sport)}
                          size={22}
                          className="shrink-0"
                        />
                      ) : null}
                      <span className="min-w-0">
                        {/*
                          Wraps on narrow screens: the stat is the end of the
                          string ("… Over 21.5 Points + Assists"), so a
                          truncated phone row would cut off exactly the part
                          that says what the line is.
                        */}
                        <span className="block [overflow-wrap:anywhere] whitespace-normal">
                          <BettingTitle text={selectionWithMarket(play)} />
                        </span>
                        {game ? (
                          <span className="text-muted-foreground mt-0.5 block text-[0.65rem] font-normal [overflow-wrap:anywhere] md:hidden">
                            {game}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </td>
                  <td className="text-muted-foreground hidden py-2.5 pr-2 [overflow-wrap:anywhere] whitespace-normal md:table-cell">
                    {game ?? "—"}
                  </td>
                  <td className="scl-data text-muted-foreground hidden py-2.5 pr-2 tabular-nums sm:table-cell">
                    {play.isEmbargoed ? "—" : displayOdds(play)}
                  </td>
                  <td className="scl-data text-muted-foreground hidden py-2.5 pr-2 tabular-nums md:table-cell">
                    {play.isEmbargoed ? "—" : formatClvPts(play.clvPts)}
                  </td>
                  <td
                    className={cn(
                      "scl-data py-2.5 pr-2 text-[0.65rem] font-semibold uppercase",
                      resultClass,
                    )}
                  >
                    {resultLabel}
                  </td>
                  <td
                    className={cn(
                      "scl-data py-2.5 pr-2 text-right font-semibold whitespace-nowrap tabular-nums",
                      resultClass,
                    )}
                  >
                    {play.profitUnits == null
                      ? "—"
                      : formatUnitDelta(play.profitUnits)}
                  </td>
                </tr>
                {expanded ? (
                  <tr id={`proof-history-${play.id}`}>
                    <td
                      colSpan={8}
                      className="bg-surface-2 px-2 py-3 sm:px-4 sm:py-4"
                    >
                      <div className="mx-auto max-w-3xl">
                        {playToProofReceipt(play, "expanded-paper")}
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>

      {canLoadMore || shown.length > initialRows.length ? (
        <div className="border-border flex flex-wrap items-center justify-end gap-2 border-t px-2 py-2 sm:px-3">
          <div className="flex items-center gap-2">
            {shown.length > initialRows.length ? (
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground min-h-11 rounded-md px-3 text-xs font-semibold underline-offset-4 hover:underline"
                onClick={() => {
                  setShown(initialRows);
                  setNextCursor(initialNextCursor);
                  setLoadError(null);
                  setExpandedId(null);
                }}
              >
                Show fewer
              </button>
            ) : null}
            {canLoadMore ? (
              <button
                type="button"
                className="border-border bg-surface-2 hover:bg-surface-3 min-h-11 rounded-md border px-3 text-xs font-semibold"
                disabled={isLoading}
                onClick={loadMore}
              >
                {isLoading
                  ? "Loading…"
                  : localRemaining.length > 0
                    ? `Show ${Math.min(PROOF_HISTORY_PAGE_SIZE, localRemaining.length)} more`
                    : "Show more"}
              </button>
            ) : null}
          </div>
          {loadError ? (
            <p
              className="basis-full text-xs text-[color:var(--scl-loss-text)]"
              role="status"
            >
              {loadError}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function proofResultLabel(play: PlayView): string {
  const state = deriveProofReceiptState({
    outcome: play.outcome,
    eventStartsAt: play.eventStartsAt,
    verificationTier: play.verificationTier,
  });
  if (state === "won") return "Won";
  if (state === "loss") return "Loss";
  if (state === "push") return "Push";
  if (state === "void") return "Void";
  if (state === "live") return "Pending";
  if (state === "awaiting-grade") return "Awaiting";
  return "Pending";
}

function proofResultClass(outcome: PlayView["outcome"]): string {
  if (outcome === "WIN") return "text-[color:var(--scl-win-text)]";
  if (outcome === "LOSS") return "text-[color:var(--scl-loss-text)]";
  return "text-muted-foreground";
}

type EvidenceMetrics = {
  record: CapperSummary["record"] | null;
  winPct: number | null;
  roi: number | null;
  units: number | null;
  graded: number;
};

function evidenceMetrics(
  capper: CapperSummary,
  evidence: PackageEvidence | null | undefined,
  scoped?: ProfileWindowStats | null,
): EvidenceMetrics {
  if (evidence === undefined) {
    if (scoped) {
      const { stats } = scoped;
      const decided = stats.wins + stats.losses;
      // Honest empties over invented zeroes: a scope with no settled result
      // has no win rate, ROI or unit total to report.
      return {
        record:
          stats.settled > 0
            ? { w: stats.wins, l: stats.losses, p: stats.pushes }
            : null,
        winPct: decided > 0 ? stats.winPct : null,
        roi: stats.settled > 0 ? stats.roi : null,
        units: stats.settled > 0 ? stats.units : null,
        graded: stats.settled,
      };
    }
    return {
      record: capper.record,
      winPct: capper.winPct,
      roi: capper.roi,
      units: capper.units,
      graded: capper.settledPicks ?? 0,
    };
  }

  const record = evidence?.record ?? null;
  const decisions = record ? record.w + record.l : 0;
  return {
    record,
    winPct: decisions > 0 && record ? (record.w / decisions) * 100 : null,
    roi: evidence?.roi ?? null,
    units: evidence?.units ?? null,
    graded: evidence?.settledPicks ?? 0,
  };
}

/**
 * The one control for the whole performance section.
 *
 * The active scope is spelled out beside the chips rather than left to a
 * highlighted pill alone: a profile that opens on a capper's best qualifying
 * stretch has to name that stretch, or a 7-day run reads as a career record.
 */
function PerformanceScopeBar({
  active,
  onSelect,
  graded,
}: {
  active: ProfilePerfWindow;
  onSelect: (window: ProfilePerfWindow) => void;
  graded: number;
}) {
  return (
    <section
      data-profile-scope-bar
      aria-label="Performance timeframe"
      className="border-border min-w-0 border-b pb-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h2 className="scl-display text-[1.375rem] leading-[1.625rem] font-semibold [overflow-wrap:anywhere]">
            Performance
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
            <span className="text-foreground font-semibold">
              {profilePerfWindowLabel(active)}
            </span>
            <span aria-hidden> · </span>
            <span className="scl-data">{graded.toLocaleString()}</span> graded
          </p>
        </div>
        <div className="-mx-1 max-w-full overflow-x-auto px-1 py-0.5">
          <div
            className="border-border bg-surface-2 inline-flex min-h-11 max-w-full flex-wrap items-center gap-0.5 rounded-[var(--scl-radius-chip)] border p-0.5"
            role="group"
            aria-label="Performance timeframe"
          >
            {PROFILE_PERF_VISIBLE_WINDOWS.map((window) => {
              const selected = active === window.key;
              return (
                <button
                  key={window.key}
                  type="button"
                  className={cn(
                    "scl-data min-h-11 min-w-11 rounded-full px-1.5 text-[0.68rem] leading-none font-semibold whitespace-nowrap tabular-nums",
                    selected
                      ? "bg-[color:var(--scl-blue)] text-[color:var(--scl-blue-ink)]"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  aria-pressed={selected}
                  aria-label={window.longLabel}
                  onClick={() => onSelect(window.key)}
                >
                  {window.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function MetricRow({
  metrics,
  avgClv,
  clvScale,
}: {
  metrics: EvidenceMetrics;
  avgClv?: number | null;
  clvScale: ReturnType<typeof perfScale>;
}) {
  // These cells render `truncateValue={false}` so a value is never ellipsised
  // mid-number. Record is by far the widest stat — a carried-over legacy record
  // reads 1714-1569-12 — so on the five-across layout it gets a wider track and
  // every cell gets a real gap. Equal tracks let it run flush into the ROI value.
  return (
    <div className="@container">
      <div
        data-profile-metric-row
        className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 xl:grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1fr] @max-[18.5rem]:grid-cols-1"
      >
        <MetricCell>
          {metrics.record ? (
            <RecordStat record={metrics.record} truncateValue={false} />
          ) : (
            <StatBlock label="Record" value="—" truncateValue={false} />
          )}
        </MetricCell>
        <MetricCell>
          {metrics.winPct != null ? (
            <WinRateStat
              winPct={metrics.winPct}
              gradedCount={metrics.graded}
              truncateValue={false}
            />
          ) : (
            <StatBlock label="Win%" value="—" truncateValue={false} />
          )}
        </MetricCell>
        <MetricCell>
          {metrics.roi != null ? (
            <RoiStat
              roi={metrics.roi}
              gradedCount={metrics.graded}
              truncateValue={false}
            />
          ) : (
            <StatBlock label="ROI" value="—" truncateValue={false} />
          )}
        </MetricCell>
        <MetricCell>
          {metrics.units != null ? (
            <UnitStat
              units={metrics.units}
              gradedCount={metrics.graded}
              truncateValue={false}
            />
          ) : (
            <StatBlock label="Units" value="—" truncateValue={false} />
          )}
        </MetricCell>
        <MetricCell>
          <StatBlock
            label="Sample"
            value={metrics.graded.toLocaleString()}
            truncateValue={false}
          />
        </MetricCell>
        <MetricCell last>
          <StatBlock
            label="CLV"
            value={avgClv != null ? formatClvPts(avgClv) : "—"}
            valueClassName={perfToneClass(clvScale.tone)}
            aria-label={clvScale.ariaLabel}
            truncateValue={false}
          />
        </MetricCell>
      </div>
    </div>
  );
}

function MetricCell({
  children,
  last = false,
}: {
  children: ReactNode;
  last?: boolean;
}) {
  return (
    <div
      className={cn(
        "border-border min-w-0 px-3 first:pl-0",
        !last && "border-r",
      )}
    >
      {children}
    </div>
  );
}
