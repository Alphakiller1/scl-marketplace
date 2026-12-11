import { z } from "zod";
import {
  defaultRecapOptions,
  recapRange,
  RECAP_PERIODS,
  type RecapOptions,
  type RecapSummary,
} from "@/lib/recaps";

const recapSettingsSchema = z.object({
  kind: z.enum(["performance", "calendar"]),
  period: z.enum(RECAP_PERIODS.map(([key]) => key)),
  sport: z.string().min(1).max(80),
  month: z.string(),
  from: z.string(),
  to: z.string(),
  format: z.enum(["portrait", "square", "story"]),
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
    const custom =
      options.kind === "performance" && options.period === "custom";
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
  const period =
    options.kind === "calendar"
      ? options.month
      : options.period === "all"
        ? `career-through-${summary.end}`
        : summary.start === summary.end
          ? summary.start
          : `${summary.start}-to-${summary.end}`;
  return `scl-${slug(handle) || "capper"}-${slug(options.sport) || "sport"}-${options.kind}-${period}-${options.format}.png`;
}
