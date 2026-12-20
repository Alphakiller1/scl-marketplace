/**
 * Eastern Time calendar-day bounds for public reporting (ticker, etc.).
 */

const ET = "America/New_York";

export function etYmd(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ET }).format(date);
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
      const hour = Number(
        new Intl.DateTimeFormat("en-US", {
          timeZone: ET,
          hour: "numeric",
          hour12: false,
          hourCycle: "h23",
        }).format(candidate),
      );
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
