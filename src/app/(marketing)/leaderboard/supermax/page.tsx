import { perfScale, perfToneClass } from "@/lib/perf-scale";
import Link from "next/link";
import { CapperAvatar } from "@/components/scl/capper-avatar";
import { formatRecord, formatRoi, formatUnits } from "@/lib/format";
import { getSupermaxLeaderboard } from "@/lib/queries/supermax";

export const metadata = { title: "Supermax leaderboard" };
export default async function SupermaxLeaderboardPage() {
  const rows = await getSupermaxLeaderboard();
  return (
    <div className="mx-auto w-full max-w-[1400px] min-w-0 px-4 py-8 sm:px-6 lg:px-8">
      <p className="scl-eyebrow">
        One <span className="scl-data font-semibold">20U</span> straight per day
      </p>
      <h1 className="scl-page-title">Supermax leaderboard</h1>
      <p className="text-muted-foreground mt-2 max-w-2xl text-sm">
        A separate view of Supermax record, units, ROI, and win percentage.
        Every play remains attributed to its sport and is counted only once
        overall.
      </p>
      <div className="@container mt-6 space-y-2">
        {rows.length ? (
          rows.map((row, index) => (
            <article
              key={row.capperId}
              className="border-border bg-card hover:bg-surface-2 relative grid min-h-[4.5rem] min-w-0 gap-y-1 rounded-[8px] border px-2.5 py-1.5 @min-[37rem]:grid-cols-[minmax(0,1fr)_minmax(23rem,55%)] @min-[37rem]:items-center @min-[37rem]:gap-x-3 @min-[37rem]:px-4"
            >
              <Link
                href={`/cappers/${row.handle}`}
                prefetch={false}
                className="focus-visible:ring-ring flex min-w-0 items-center gap-2 rounded-[8px] after:absolute after:inset-0 after:rounded-[8px] focus-visible:ring-2 focus-visible:outline-none @min-[37rem]:min-h-11"
              >
                <span className="scl-data text-muted-foreground w-7 shrink-0 text-sm font-bold">
                  #{index + 1}
                </span>
                <CapperAvatar
                  name={row.handle}
                  src={row.avatarUrl}
                  size="sm"
                  className="size-7 max-[280px]:hidden"
                />
                <span className="min-w-0 text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">
                  @{row.handle}
                </span>
              </Link>
              <dl className="grid min-w-0 grid-cols-[1.15fr_1.2fr_1fr_1fr] gap-x-1 text-right @max-[18rem]:grid-cols-2 @max-[18rem]:gap-y-2 @min-[37rem]:gap-x-3">
                {(
                  [
                    [
                      "Record",
                      formatRecord(row.wins, row.losses, row.pushes),
                      null,
                    ],
                    [
                      "Units",
                      formatUnits(row.units),
                      perfScale("units", row.units),
                    ],
                    ["ROI", formatRoi(row.roi), perfScale("roi", row.roi)],
                    [
                      "Win%",
                      `${row.winPct.toFixed(1)}%`,
                      perfScale("winPct", row.winPct),
                    ],
                  ] as const
                ).map(([label, value, scale]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-muted-foreground text-[0.65rem] leading-3 tracking-wide uppercase">
                      {label}
                    </dt>
                    <dd
                      className={`scl-data mt-0.5 text-[0.8125rem] leading-4 font-bold [overflow-wrap:anywhere] max-[350px]:text-[0.7rem] @min-[37rem]:text-sm ${scale ? perfToneClass(scale.tone) : ""}`}
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
          ))
        ) : (
          <p className="border-border bg-card text-muted-foreground rounded-xl border p-5 text-sm">
            No graded Supermax plays yet.
          </p>
        )}
      </div>
    </div>
  );
}
