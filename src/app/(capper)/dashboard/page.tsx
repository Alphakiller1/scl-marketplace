import { SclLogo } from "@/components/scl-logo";
import Link from "next/link";
import { ClipboardList, MailWarning, Images, ArrowUpRight } from "lucide-react";

import { gradeRequestPickKey } from "@/lib/grade-requests";
import { getCurrentAccount } from "@/lib/session";
import {
  getOpenGradeRequestsForCapper,
  type OpenGradeRequestsByPick,
} from "@/lib/queries/grade-requests";
import {
  getCapperLegacyRecords,
  getCapperParlays,
  getCapperPlays,
  mergeRecordEntries,
} from "@/lib/queries/plays";
import { computeCapperStats, computeStatsBySport } from "@/lib/stats";
import {
  filterPlaysAfterLegacySnapshot,
  mergeCareerSportRecords,
} from "@/lib/legacy-sport-records";
import { buildPerformanceTrend } from "@/lib/leaderboard";
import { parlayReportingSport } from "@/lib/parlay-sport";
import { NewPickButton } from "@/components/scl/new-pick-button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/scl/states";
import { SectionHeader } from "@/components/scl/section";
import { LegacySportBreakdown } from "@/components/scl/legacy-sport-breakdown";
import { ParlayListItem, PlayListItem } from "@/components/scl/play-list-item";
import { PerformanceScoreboard } from "@/components/scl/performance-scoreboard";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  // Cached per request and already loaded by the layout's requireCapperAccess,
  // so this costs nothing beyond a fresh handle for the greeting.
  const user = await getCurrentAccount();
  const verified = Boolean(user?.emailVerified);
  const [plays, parlays, legacy, openRequests] = user
    ? await Promise.all([
        getCapperPlays(user.id),
        getCapperParlays(user.id),
        getCapperLegacyRecords(user.id),
        getOpenGradeRequestsForCapper(user.id),
      ])
    : [
        [],
        [],
        { baseline: null, bySport: [], capturedAt: null },
        {} as OpenGradeRequestsByPick,
      ];
  // The carried-over legacy total is part of the capper's record on every
  // public surface, so it is part of it here too. Without it the dashboard
  // reported a different career than the profile it links to.
  const stats = computeCapperStats(
    [
      ...plays.map((play) => ({
        outcome: play.outcome,
        units: play.units,
        profitUnits: play.profitUnits,
      })),
      ...parlays.map((parlay) => ({
        outcome: parlay.outcome,
        units: parlay.units,
        profitUnits: parlay.profitUnits,
      })),
    ],
    legacy.baseline,
  );
  const sclPositions = filterPlaysAfterLegacySnapshot(
    [
      ...plays.map((play) => ({
        sport: play.sport,
        outcome: play.outcome,
        units: play.units,
        profitUnits: play.profitUnits,
        createdAt: play.createdAt,
      })),
      ...parlays.map((parlay) => ({
        sport: parlayReportingSport(parlay.legs),
        outcome: parlay.outcome,
        units: parlay.units,
        profitUnits: parlay.profitUnits,
        createdAt: parlay.createdAt,
      })),
    ],
    legacy.capturedAt,
  );
  const sclBySport = computeStatsBySport(sclPositions);
  const bySport = mergeCareerSportRecords({
    legacyBySport: legacy.bySport,
    allBaseline: legacy.capturedAt ? null : legacy.baseline,
    sclBySport,
  });
  const positions = mergeRecordEntries(plays, parlays);
  const recent = positions.slice(0, 6);
  const performanceTrend = buildPerformanceTrend(
    [...positions].reverse().map((position) => ({
      outcome: position.outcome,
      profitUnits: position.profitUnits,
    })),
  );

  return (
    <div className="space-y-7 sm:space-y-8">
      <header className="scl-masthead">
        <div className="scl-eyebrow">
          <SclLogo className="mr-1 inline-block size-7 align-middle" />
          Capper dashboard
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="scl-page-title">
              Welcome{user?.name ? `, ${user.name}` : ""}
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">
              Your record updates as picks are graded. Pending picks are
              excluded.
            </p>
          </div>
          <nav
            aria-label="Dashboard shortcuts"
            className="flex max-w-full flex-wrap gap-2"
          >
            <Link className="scl-shortcut inline-flex" href="/dashboard/picks">
              <ClipboardList aria-hidden className="size-4" />
              My picks
            </Link>
            <Link className="scl-shortcut inline-flex" href="/dashboard/recaps">
              <Images aria-hidden className="size-4" />
              Recaps
              <ArrowUpRight aria-hidden className="size-3.5" />
            </Link>
            <NewPickButton className="min-h-11 min-[20rem]:max-sm:hidden min-[62rem]:hidden" />
          </nav>
        </div>
      </header>

      {!verified ? (
        <Card className="flex items-start gap-3 border-[color:var(--scl-line)] bg-[color:var(--scl-ink-800)] p-4">
          <MailWarning className="mt-0.5 size-5 shrink-0 text-[color:var(--scl-muted-label)]" />
          <div className="text-sm">
            <p className="font-medium">
              Verify Your Email To Start Logging Plays
            </p>
            <p className="text-muted-foreground">
              We sent a verification link when you signed up. Gated capper
              actions unlock once your email is confirmed.
            </p>
          </div>
        </Card>
      ) : null}

      <div className="scl-reveal">
        <PerformanceScoreboard
          record={{
            w: stats.wins,
            l: stats.losses,
            p: stats.pushes,
          }}
          winPct={stats.winPct}
          units={stats.units}
          roi={stats.roi}
          settled={stats.settled}
          pending={stats.pending}
          performanceTrend={performanceTrend}
        />
      </div>

      {bySport.length ? (
        <section
          className="scl-reveal"
          style={{ animationDelay: "80ms" }}
          aria-label="Record by sport"
        >
          <LegacySportBreakdown records={bySport} />
        </section>
      ) : null}

      <section
        className="scl-reveal space-y-4"
        style={{ animationDelay: "140ms" }}
      >
        <SectionHeader
          icon={ClipboardList}
          title="Recent Plays"
          href={positions.length ? "/dashboard/picks" : undefined}
        />
        {recent.length ? (
          <div className="space-y-2">
            {recent.map((e) =>
              e.kind === "parlay" ? (
                <ParlayListItem
                  key={`parlay-${e.id}`}
                  parlay={e}
                  dashboard
                  openRequests={
                    openRequests[gradeRequestPickKey("parlay", e.id)]
                  }
                />
              ) : (
                <PlayListItem
                  key={e.id}
                  play={e}
                  dashboard
                  openRequests={
                    openRequests[gradeRequestPickKey("straight", e.id)]
                  }
                />
              ),
            )}
          </div>
        ) : (
          <EmptyState
            icon={ClipboardList}
            title="No Plays Yet"
            description="Submit your first play to start building a verified record."
            action={<NewPickButton variant="outline" />}
          />
        )}
      </section>
    </div>
  );
}
