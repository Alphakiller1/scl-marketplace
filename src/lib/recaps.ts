import { computeCapperStats, type CapperStats } from "@/lib/stats";

export const RECAP_PERIODS = [
  ["yesterday", "Yesterday"],
  ["7", "Last 7 days"],
  ["14", "Last 14 days"],
  ["30", "Last 30 days"],
  ["60", "Last 60 days"],
  ["90", "Last 90 days"],
  ["ytd", "Year to date"],
  ["all", "All time"],
  ["custom", "Custom dates"],
] as const;
export type RecapPeriod = (typeof RECAP_PERIODS)[number][0];
/**
 * The profile scope that matches each recap period, so the link under a
 * recap opens the same numbers the graphic shows. A custom range and a
 * month calendar have no profile equivalent, so they link unscoped.
 */
export const RECAP_PERIOD_WINDOW: Partial<Record<RecapPeriod, string>> = {
  yesterday: "1d",
  "7": "7d",
  "14": "14d",
  "30": "30d",
  "60": "60d",
  "90": "90d",
  ytd: "ytd",
  all: "all",
};
export type RecapPosition = {
  date: string;
  sport: string;
  outcome: "WIN" | "LOSS" | "PUSH";
  verified: boolean;
  units: number;
  profitUnits: number;
  /**
   * The pick as a reader needs to see it, for the pick log card: a play's
   * selection with its prop stat spelled out, or "3-leg parlay". Only the
   * log draws it; the performance and calendar cards read the aggregates.
   */
  selection: string;
};
/**
 * How many picks a pick log can hold per format, before rows stop being
 * legible at 1080px wide. Story is the tallest canvas and square the
 * shortest, so each carries its own ceiling rather than one shared floor.
 */
export const RECAP_PICK_LIMIT: Record<RecapOptions["format"], number> = {
  square: 8,
  portrait: 12,
  // A story is the tallest canvas but not the roomiest: Instagram's reply
  // bar reserves its bottom ~250px, so it holds only two rows more than
  // portrait before the type stops carrying.
  story: 14,
};
export const RECAP_PICK_MINIMUM = 3;
/** The count a pick log will actually draw: the ask, clamped to the format. */
export function recapPickCount(options: RecapOptions): number {
  const limit = RECAP_PICK_LIMIT[options.format];
  if (!Number.isFinite(options.picks)) return Math.min(6, limit);
  return Math.min(
    limit,
    Math.max(RECAP_PICK_MINIMUM, Math.floor(options.picks)),
  );
}
export type RecapData = {
  userId: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
  today: string;
  positions: RecapPosition[];
  career: CapperStats;
  careerBySport: { sport: string; stats: CapperStats }[];
  hasLegacy: boolean;
};
export type RecapOptions = {
  kind: "performance" | "calendar" | "picks";
  period: RecapPeriod;
  sport: string;
  month: string;
  from: string;
  to: string;
  format: "portrait" | "square" | "story";
  /** How many of the capper's most recent picks the pick log lists. */
  picks: number;
  visible: {
    sport: boolean;
    units: boolean;
    record: boolean;
    roi: boolean;
  };
};
export type RecapSummary = {
  stats: CapperStats;
  rows: RecapPosition[];
  /** The rows a pick log lists: the newest first, clamped to the format. */
  picks: RecapPosition[];
  title: string;
  start: string;
  end: string;
  coverage: string;
  independentlyVerified: boolean;
  days: { date: string; day: number; stats: CapperStats }[];
};
export function recapDay(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}-${parts.find((p) => p.type === "day")!.value}`;
}
export function isRecapDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
function addDays(value: string, days: number) {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function recapRange(
  options: RecapOptions,
  today: string,
): [string, string] {
  if (options.kind === "calendar") {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(options.month))
      throw Error("Choose a valid calendar month.");
    if (options.month > today.slice(0, 7))
      throw Error("Choose this month or an earlier month.");
    const start = options.month + "-01";
    const nextMonth = addDays(start, 32).slice(0, 7) + "-01";
    return [start, addDays(nextMonth, -1)];
  }
  if (options.period === "custom") {
    if (
      !isRecapDate(options.from) ||
      !isRecapDate(options.to) ||
      options.from > options.to
    )
      throw Error("Choose a valid start and end date, in order.");
    if (options.to > today)
      throw Error("The end date cannot be in the future.");
    return [options.from, options.to];
  }
  const end = addDays(today, -1);
  if (options.period === "all") return ["1900-01-01", today];
  if (options.period === "ytd") return [`${today.slice(0, 4)}-01-01`, today];
  if (options.period === "yesterday") return [end, end];
  return [addDays(today, -Number(options.period)), end];
}
export function summarizeRecap(
  data: RecapData,
  options: RecapOptions,
): RecapSummary {
  const [start, end] = recapRange(options, data.today);
  const rows = data.positions.filter(
    (p) =>
      p.date >= start &&
      p.date <= end &&
      p.date <= data.today &&
      (options.sport === "ALL" || p.sport === options.sport),
  );
  const career = options.kind === "performance" && options.period === "all";
  const stats = career
    ? options.sport === "ALL"
      ? data.career
      : (data.careerBySport.find((s) => s.sport === options.sport)?.stats ??
        computeCapperStats([]))
    : computeCapperStats(rows);
  const title =
    options.kind === "calendar"
      ? new Intl.DateTimeFormat("en-US", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(start + "T12:00:00Z"))
      : RECAP_PERIODS.find((p) => p[0] === options.period)![1];
  const days: RecapSummary["days"] = [];
  if (options.kind === "calendar") {
    const count = Number(end.slice(8));
    for (let day = 1; day <= count; day++) {
      const date = `${options.month}-${String(day).padStart(2, "0")}`;
      days.push({
        date,
        day,
        stats: computeCapperStats(rows.filter((p) => p.date === date)),
      });
    }
  }
  return {
    rows,
    /*
     * Newest first, then clamped. `rows` arrives in the order the query
     * built it - newest slate first - and sorting by date is stable, so
     * two picks on one slate keep the order they were logged in.
     */
    picks:
      options.kind === "picks"
        ? [...rows]
            .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
            .slice(0, recapPickCount(options))
        : [],
    stats,
    title,
    start,
    end,
    days,
    independentlyVerified:
      rows.length > 0 &&
      rows.length === stats.settled &&
      !(career && data.hasLegacy) &&
      rows.every((position) => position.verified),
    /**
     * Only a recap that leaves something out says so. The owner removed
     * "Settled SCL positions - pending and void excluded": every recap is
     * settled positions, so it disclosed nothing, and the footer now carries
     * the standing "Historical SCL-tracked results" line. The two legacy
     * cases still exclude real data, so they keep their note.
     */
    coverage:
      career && data.hasLegacy
        ? "Includes imported career totals"
        : // The owner removed the dated-picks note: a dated recap excluding
          // undated legacy totals is the normal case, not a caveat.
          "",
  };
}
export function bestRecap(
  data: RecapData,
  options: RecapOptions,
  metric: "units" | "roi" | "winPct",
  minimum: number,
) {
  return (
    RECAP_PERIODS.filter(([p]) => p !== "custom")
      .map(([period]) => ({
        period,
        summary: summarizeRecap(data, {
          ...options,
          kind: "performance",
          period,
        }),
      }))
      .filter(
        ({ summary: { stats } }) =>
          stats.settled >= Math.max(1, minimum) &&
          (metric !== "winPct" || stats.wins + stats.losses > 0) &&
          (metric !== "roi" || stats.stakedUnits > 0),
      )
      .sort((a, b) => b.summary.stats[metric] - a.summary.stats[metric])[0] ??
    null
  );
}
export function defaultRecapOptions(today: string): RecapOptions {
  return {
    kind: "performance",
    period: "30",
    sport: "ALL",
    month: addDays(today, -Number(today.slice(8))).slice(0, 7),
    from: addDays(today, -30),
    to: addDays(today, -1),
    format: "portrait",
    picks: 6,
    visible: { sport: true, units: true, record: true, roi: true },
  };
}
