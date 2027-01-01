import { ChartNoAxesCombined } from "lucide-react";

import { hasSignal, MIN_GRADED_FOR_SIGNAL } from "@/lib/sample";
import { Card } from "@/components/ui/card";
import { PerformanceSparkline } from "@/components/scl/performance-sparkline";
import { StatBlock } from "@/components/scl/stat";
import { formatRecord, formatRoi, formatUnits, signTone } from "@/lib/format";

export function PerformanceScoreboard({
  record,
  winPct,
  units,
  roi,
  settled,
  pending,
  performanceTrend,
}: {
  record: { w: number; l: number; p: number };
  winPct: number;
  units: number;
  roi: number;
  settled: number;
  pending: number;
  performanceTrend?: number[];
}) {
  const hasDecisions = record.w + record.l > 0;

  return (
    <Card className="scl-score gap-0 overflow-hidden p-0">
      <div className="border-border flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-4 py-2">
        <div className="flex items-center gap-2">
          <ChartNoAxesCombined
            className="size-4 text-[color:var(--scl-blue)]"
            aria-hidden
          />
          <h2 className="scl-display text-xl font-semibold">
            Tracked performance
          </h2>
        </div>
        <span className="text-muted-foreground text-xs">
          <span className="nums text-foreground font-semibold tabular-nums">
            {settled.toLocaleString()}
          </span>{" "}
          graded ·{" "}
          <span className="nums text-foreground font-semibold tabular-nums">
            {pending.toLocaleString()}
          </span>{" "}
          pending
        </span>
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="scl-score-stats">
          <StatBlock
            label="Record"
            value={formatRecord(record.w, record.l, record.p)}
          />
          <StatBlock
            label="Win %"
            value={hasDecisions ? `${winPct.toFixed(1)}%` : "—"}
          />
          <StatBlock
            label="Units"
            value={settled ? formatUnits(units) : "0"}
            tone={signTone(units)}
          />
          <StatBlock
            label="ROI"
            value={settled ? formatRoi(roi) : "—"}
            tone={signTone(roi)}
          />
        </div>
        <div className="border-border bg-surface-2/50 flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 lg:border-t-0 lg:border-l">
          {hasSignal(settled) &&
          performanceTrend &&
          performanceTrend.length > 1 ? (
            <>
              <span className="scl-eyebrow">Unit trend</span>
              <PerformanceSparkline
                points={performanceTrend}
                gradedCount={settled}
                className="h-10 w-40"
                label="Your cumulative unit trend"
              />
            </>
          ) : (
            <span className="text-muted-foreground text-sm">
              {hasSignal(settled)
                ? "No recent unit trend yet."
                : `Unit trend appears after ${MIN_GRADED_FOR_SIGNAL} graded picks.`}
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}
