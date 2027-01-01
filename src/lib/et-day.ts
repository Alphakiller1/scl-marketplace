/**
 * Eastern Time calendar-day bounds for public reporting (ticker, etc.).
 */

const ET = "America/New_York";

/**
 * Shared on purpose. Building a formatter costs far more than using one, and
 * `startOfEtYmd` tries dozens of candidates per call: with a new formatter each
 * time, one /packages rebuild held the CPU for seconds and froze every other
 * request on the same function instance.
 */
const ET_YMD = new Intl.DateTimeFormat("en-CA", { timeZone: ET });
const ET_HOUR = new Intl.DateTimeFormat("en-US", {
  timeZone: ET,
  hour: "numeric",
  hour12: false,
  hourCycle: "h23",
});

export function etYmd(date: Date): string {
  return ET_YMD.format(date);
}

const ET_INSTANT = new Intl.DateTimeFormat("en-US", {
  timeZone: ET,
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

/**
 * "Dec 15, 2026, 7:30 PM EST" — an instant on the operations clock.
 *
 * Admin surfaces used to print the stored instant as a raw UTC ISO string.
 * Every tip-off after 7pm Eastern then carried the *next* day's date, so a
 * game played on the 15th read as the 16th and looked like bad data. The
 * zone abbreviation is kept so the reading can never be ambiguous again.
 */
export function formatEtInstant(
  value: Date | string | null | undefined,
): string | null {
  if (value == null) return null;
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return null;
  return ET_INSTANT.format(date);
}

/** UTC instant when an ET calendar day (YYYY-MM-DD) begins. */
export function startOfEtYmd(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  const base = Date.UTC(y, m - 1, d, 0, 0, 0);
  for (let offsetH = -30; offsetH <= 30; offsetH++) {
    const candidate = new Date(base + offsetH * 3_600_000);
    if (etYmd(candidate) === ymd) {
      const hour = Number(ET_HOUR.format(candidate));
      // Some ICU builds emit "24" for midnight even with hour12: false.
      if (hour === 0 || hour === 24) return candidate;
    }
  }
  return new Date(base + 5 * 3_600_000);
}

/**
 * Inclusive start / exclusive end for an ET calendar day.
 * `dayOffset` 0 = today ET, -1 = yesterday ET.
 */
export function etDayBounds(
  dayOffset = 0,
  now = new Date(),
): { start: Date; end: Date } {
  const [anchorY, anchorM, anchorD] = etYmd(now).split("-").map(Number);
  const ymd = new Date(Date.UTC(anchorY, anchorM - 1, anchorD + dayOffset))
    .toISOString()
    .slice(0, 10);
  const start = startOfEtYmd(ymd);
  const [y, m, d] = ymd.split("-").map(Number);
  const endYmd = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  const end = startOfEtYmd(endYmd);
  return { start, end };
}

/**
 * UTC instant when the current Eastern calendar year began.
 *
 * YTD is a reporting scope, and every other public scope on this platform is
 * anchored to ET (see `etDayBounds`). Anchoring to UTC instead would pull the
 * evening of Dec 31 ET into the new year, so a pick logged during New Year's
 * Eve games would land in the wrong YTD.
 */
export function etYearStart(now = new Date()): Date {
  const year = etYmd(now).slice(0, 4);
  return startOfEtYmd(`${year}-01-01`);
}

export function etMonthStart(now = new Date()): Date {
  return startOfEtYmd(etYmd(now).slice(0, 7) + "-01");
}

/** First day (`YYYY-MM-DD`) of a calendar period on the Eastern clock. */
export type EtPeriod = "month" | "quarter" | "year";

function periodStartYmd(ymd: string, period: EtPeriod, offset: number): string {
  const [year, month] = ymd.split("-").map(Number);
  const size = period === "month" ? 1 : period === "quarter" ? 3 : 12;
  const first = Math.floor((month - 1) / size) * size + offset * size;
  return new Date(Date.UTC(year, first, 1)).toISOString().slice(0, 10);
}

/**
 * First and last calendar day of the month, quarter or year holding `ymd`.
 * `offset` -1 is the period before it, which is always complete.
 */
export function etPeriodDays(
  ymd: string,
  period: EtPeriod,
  offset = 0,
): { first: string; last: string } {
  const next = new Date(
    periodStartYmd(ymd, period, offset + 1) + "T00:00:00Z",
  ).getTime();
  return {
    first: periodStartYmd(ymd, period, offset),
    last: new Date(next - 86_400_000).toISOString().slice(0, 10),
  };
}

/** Inclusive start / exclusive end of an Eastern calendar period. */
export function etPeriodBounds(
  period: EtPeriod,
  offset = 0,
  now = new Date(),
): { start: Date; end: Date } {
  const today = etYmd(now);
  return {
    start: startOfEtYmd(periodStartYmd(today, period, offset)),
    end: startOfEtYmd(periodStartYmd(today, period, offset + 1)),
  };
}

const ET_WALL_CLOCK = new Intl.DateTimeFormat("en-CA", {
  timeZone: ET,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** An instant as a `datetime-local` value on the Eastern clock. */
export function toEtInput(date: Date): string {
  const parts = ET_WALL_CLOCK.formatToParts(date);
  const read = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${read("year")}-${read("month")}-${read("day")}T${read("hour")}:${read("minute")}`;
}

/**
 * The instant a `datetime-local` value names when it is read as Eastern time.
 *
 * Null when the value is malformed, or names a time that does not exist (the
 * hour skipped each March). In the repeated hour each November the first
 * occurrence wins.
 */
export function fromEtInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  for (const offset of ["-04:00", "-05:00"]) {
    const candidate = new Date(`${value}:00${offset}`);
    if (Number.isNaN(candidate.getTime())) return null;
    if (toEtInput(candidate) === value) return candidate;
  }
  return null;
}
