import { z } from "zod";
import {
  defaultRecapOptions,
  recapRange,
  RECAP_PERIODS,
  RECAP_CALENDAR_SPANS,
  RECAP_PICK_LIMIT,
  RECAP_PICK_MINIMUM,
  type RecapOptions,
  type RecapSummary,
} from "@/lib/recaps";

const recapSettingsSchema = z.object({
  kind: z.enum(["performance", "calendar", "picks", "rank"]),
  period: z.enum(RECAP_PERIODS.map(([key]) => key)),
  sport: z.string().min(1).max(80),
  month: z.string(),
  from: z.string(),
  to: z.string(),
  format: z.enum(["portrait", "square", "story"]),
  // Defaulted, not required: a setting saved before the pick log existed
  // carries no count, and should restore rather than be thrown away.
  picks: z
    .number()
    .int()
    .min(RECAP_PICK_MINIMUM)
    .max(Math.max(...Object.values(RECAP_PICK_LIMIT)))
    .default(6),
  // Also defaulted: a calendar saved before spans existed covered a month,
  // and must still restore as one rather than silently become a 30-day grid.
  calendarSpan: z
    .enum(RECAP_CALENDAR_SPANS.map(([key]) => key))
    .default("month"),
  // Which standing a rank card publishes. Defaulted to "", meaning "the best
  // one available" - a saved placement can lapse when the board moves, and
  // falling back to the capper's best current standing beats restoring a
  // claim that is no longer true.
  placement: z.string().max(60).default(""),
  // No `date`: the owners made the period and as-of date compulsory, so the
  // toggle is gone. Zod strips the key, which lets a setting saved before
  // that change restore instead of being thrown away.
  visible: z.object({
    sport: z.boolean(),
    units: z.boolean(),
    record: z.boolean(),
    roi: z.boolean(),
  }),
});

export function readRecapSettings(
  value: string | null,
  today: string,
): RecapOptions | null {
  if (!value) return null;
  try {
    const parsed = recapSettingsSchema.safeParse(JSON.parse(value));
    if (!parsed.success) return null;
    const options = parsed.data;
    recapRange(options, today);
    const defaults = defaultRecapOptions(today);
    // Both a pick log and a calendar can carry custom dates; they just ask
    // for them through different fields.
    const custom =
      options.kind === "calendar"
        ? options.calendarSpan === "custom"
        : options.period === "custom";
    return {
      ...options,
      month: options.kind === "calendar" ? options.month : defaults.month,
      from: custom ? options.from : defaults.from,
      to: custom ? options.to : defaults.to,
    };
  } catch {
    return null;
  }
}

export function recapExportName(
  handle: string,
  options: RecapOptions,
  summary: Pick<RecapSummary, "start" | "end">,
): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
  // A rank card has no period of its own - its scope is the standing's
  // board window, which lives in `placement` - so it is named for that
  // rather than for whatever the timeframe picker was last left on.
  if (options.kind === "rank") {
    const scope = options.placement ? slug(options.placement) : "best";
    return `scl-${slug(handle) || "capper"}-rank-${scope}-${options.format}.png`;
  }
  const period =
    // A calendar names its month only while it draws one. A span's `month`
    // is whatever the picker was last left on, which has nothing to do
    // with the days the card covers.
    options.kind === "calendar" && options.calendarSpan === "month"
      ? options.month
      : options.kind !== "calendar" && options.period === "all"
        ? `career-through-${summary.end}`
        : summary.start === summary.end
          ? summary.start
          : `${summary.start}-to-${summary.end}`;
  return `scl-${slug(handle) || "capper"}-${slug(options.sport) || "sport"}-${options.kind}-${period}-${options.format}.png`;
}
