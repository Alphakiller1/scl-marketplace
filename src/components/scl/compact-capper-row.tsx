import Link from "next/link";

import { CapperAvatar } from "@/components/scl/capper-avatar";
import { CapperIdentityLabel } from "@/components/scl/capper-identity-label";
import { SportTag } from "@/components/scl/badges";
import { RankBadge } from "@/components/scl/rank-badge";

import { cn } from "@/lib/utils";
import { perfScale, perfToneClass } from "@/lib/perf-scale";
import { countLabel } from "@/lib/league-action";
import { isProvisional } from "@/lib/sample";
import type { CapperSummary } from "@/lib/mock";
import { publicRecordDisplay } from "@/lib/public-record-display";

export function CompactCapperRow({
  capper,
  rank,
  primaryMetric,
  variant = "card",
}: {
  capper: CapperSummary;
  rank: number | null | undefined;
  primaryMetric: "units" | "roi";
  /** Flush hairline row for live evidence panes (no nested card). */
  variant?: "card" | "flush";
}) {
  const graded = capper.settledPicks ?? 0;
  // Career sample for the maturity claim; window sample stays the caption.
  const career = capper.lifetimeGraded ?? graded;
  const display = publicRecordDisplay(capper);
  const hasGradedRecord = display.hasGradedRecord;
  const provisional = isProvisional(career);
  const primaryValue = hasGradedRecord
    ? primaryMetric === "units"
      ? display.units
      : display.roi
    : "—";
  const unitsClass = perfToneClass(
    perfScale("units", hasGradedRecord ? capper.units : null).tone,
  );
  const roiClass = perfToneClass(
    perfScale("roi", hasGradedRecord ? capper.roi : null).tone,
  );
  const secondaryValue = hasGradedRecord
    ? primaryMetric === "units"
      ? `${display.roi} ROI`
      : `${display.units} Units`
    : "—";
  const flush = variant === "flush";
  const sample = !hasGradedRecord
    ? "No graded picks"
    : countLabel(graded, "graded pick", "graded picks");
  return (
    <Link
      href={`/cappers/${capper.handle}`}
      prefetch={false}
      className={cn(
        // Container-relative rem breakpoints: they respond to enlarged text as
        // well as to narrow screens, which viewport breakpoints do not.
        "focus-visible:ring-ring @container block min-w-0 rounded-[8px] outline-none focus-visible:ring-2",
        flush
          ? "hover:bg-surface-2/60 focus-visible:ring-inset"
          : "border-border bg-card active:bg-surface-2 border px-2.5 max-[361px]:px-1.5",
      )}
    >
      <div className="grid min-h-[4.5rem] min-w-0 grid-cols-[1.75rem_1.75rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 py-2 @max-[19.9rem]:gap-x-1 @max-[19.9rem]:py-1 @max-[17rem]:grid-cols-[1.75rem_minmax(0,1fr)]">
        <RankBadge
          rank={rank}
          settledPicks={career}
          className="size-7 text-xs"
        />
        <CapperAvatar
          name={capper.name}
          src={capper.avatarUrl}
          size="sm"
          className="size-7 @max-[17rem]:hidden"
        />
        <CapperIdentityLabel
          capper={capper}
          compact
          primaryClassName="flex-initial whitespace-normal [overflow-wrap:anywhere] text-[0.9375rem] @max-[19.9rem]:text-[0.8125rem]"
        />
        <div className="min-w-0 text-right @max-[17rem]:col-span-full">
          <span className="sr-only">
            {primaryMetric === "units" ? "Units" : "ROI"}
          </span>
          <span
            className={cn(
              "scl-data text-base font-bold [overflow-wrap:anywhere] @max-[19.9rem]:text-sm",
              primaryMetric === "units" ? unitsClass : roiClass,
            )}
          >
            {primaryValue}
          </span>
          {provisional && (
            <span className="text-muted-foreground block text-[0.6875rem]">
              Provisional
            </span>
          )}
        </div>
        <div
          className={cn(
            "scl-data text-muted-foreground col-span-full grid min-w-0 items-center gap-x-1 gap-y-1 text-right text-[0.6875rem] leading-4 font-medium [overflow-wrap:anywhere] sm:text-xs",
            flush
              ? "grid-cols-2"
              : "grid-cols-[minmax(0,1fr)_4.5rem_3.5rem_4.75rem] sm:grid-cols-[minmax(0,1fr)_1fr_1fr_4.75rem] @max-[19.9rem]:grid-cols-2",
          )}
        >
          <span className="flex min-w-0 items-center gap-1 text-left">
            {capper.topSport !== "—" && (
              <SportTag
                sport={capper.topSport}
                markOnly
                className="size-[1.125rem] @max-[19.9rem]:hidden"
              />
            )}
            <span className="min-w-0">{display.record}</span>
          </span>
          {!flush && (
            <>
              <span aria-label={sample}>
                {hasGradedRecord
                  ? `${graded.toLocaleString("en-US")} graded`
                  : sample}
              </span>
              <span className="@max-[19.9rem]:text-left">
                {display.winPct} win
              </span>
            </>
          )}
          <span
            className={cn(
              "font-semibold",
              primaryMetric === "units" ? roiClass : unitsClass,
            )}
          >
            {secondaryValue}
          </span>
        </div>
      </div>
    </Link>
  );
}
