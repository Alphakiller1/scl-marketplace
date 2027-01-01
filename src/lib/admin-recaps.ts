/**
 * Site-admin recap scope, copy, and scheduling — pure logic, no DOM or DB.
 *
 * Three recaps, all drawn from the public leaderboard and honors the site
 * already publishes, so a graphic can never claim a number the board does not:
 *
 * - `leaderboard` — the top ten cappers in a window, with a sport filter.
 * - `podium` — the top three from that same board, one card each.
 * - `honors` — a completed honors period, by units or by ROI.
 *
 * The owners' recap rules from the capper side carry over unchanged: the
 * period and the as-of date are compulsory on every graphic, and the
 * watermark is one line reading SPORTS CAPPERS LEADERBOARD. See
 * `docs/CAPPER_RECAPS.md`.
 */

import {
  RECAP_DISCLAIMER,
  SCL_PUBLIC_DOMAIN,
  SCL_RECAP_PITCH,
} from "@/lib/brand";
import { etDayBounds, etPeriodDays, etYmd } from "@/lib/et-day";
import { formatRecord, formatRoi, formatUnits } from "@/lib/format";
import {
  LEADERBOARD_WINDOWS,
  leaderboardWindowBounds,
  type LeaderboardWindow,
} from "@/lib/leaderboard";

export const ADMIN_RECAP_KINDS = [
  ["leaderboard", "Site Wide Performance"],
  ["podium", "Top 3 Cappers"],
  ["honors", "Honors"],
] as const;

export type AdminRecapKind = (typeof ADMIN_RECAP_KINDS)[number][0];

/** Cappers on a site-wide board graphic. The owners asked for ten. */
export const LEADERBOARD_RECAP_ROWS = 10;
/** Cards in a podium recap: gold, silver, bronze. */
export const PODIUM_RECAP_ROWS = 3;

export type AdminRecapMetric = "units" | "roi";

export type AdminRecapOptions = {
  kind: AdminRecapKind;
  /** Scope for leaderboard and podium recaps. */
  window: LeaderboardWindow;
  /** Canonical sport key, or ALL. */
  sport: string;
  /** Which column an honors recap ranks by. Ignored elsewhere. */
  metric: AdminRecapMetric;
  /** Honors period key, e.g. `2026-09`. Empty means the latest completed. */
  honorsPeriodKey: string;
  format: AdminRecapFormat;
};

export const ADMIN_RECAP_FORMATS = ["portrait", "square", "story"] as const;
export type AdminRecapFormat = (typeof ADMIN_RECAP_FORMATS)[number];

export type AdminRecapRow = {
  rank: number;
  name: string;
  handle: string;
  avatarUrl?: string;
  record: { w: number; l: number; p: number };
  units: number;
  roi: number;
  verified: boolean;
  /** Account verification alone says nothing about the displayed results. */
  resultsVerified?: boolean;
  includesLegacy?: boolean;
};

export type AdminHonorRow = {
  categoryLabel: string;
  resultsVerified?: boolean;
  handle: string;
  units: number;
  roi: number;
};

export type AdminRecapData = {
  /** ET slate day the recap was generated, `YYYY-MM-DD`. */
  today: string;
  rows: AdminRecapRow[];
  honors: AdminHonorRow[];
  /** Human label for the honors period, e.g. `September 2026`. */
  honorsPeriodLabel: string;
};

const MONTH_ABBR = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];

export function defaultAdminRecapOptions(): AdminRecapOptions {
  return {
    kind: "leaderboard",
    window: "30d",
    sport: "ALL",
    metric: "units",
    honorsPeriodKey: "",
    format: "portrait",
  };
}

/**
 * The scope a recap covers on a given Eastern day.
 *
 * A recap reports completed days. On the first day of a month, quarter or year
 * the current period has none, so the recap covers the one that just ended:
 * "Year to date" on January 1 is last year. Without this the board came back
 * empty under a range that ran backwards, `JAN 1, 2027 – DEC 31, 2026`.
 */
export function resolveAdminRecapOptions(
  o: AdminRecapOptions,
  today: string,
): AdminRecapOptions {
  return { ...o, window: resolveRecapWindow(o.window, today) };
}

export function resolveRecapWindow(
  window: LeaderboardWindow,
  today: string,
): LeaderboardWindow {
  if (window !== "month" && window !== "quarter" && window !== "year")
    return window;
  return etPeriodDays(today, window).first === today
    ? (`last-${window}` as const)
    : window;
}

/**
 * Headline period, e.g. `LAST 90 DAYS`.
 *
 * Reads off `LEADERBOARD_WINDOWS` rather than a second list of its own: a
 * graphic and the board it came from must name the same scope.
 */
export function adminRecapPeriodLabel(window: LeaderboardWindow): string {
  const long =
    LEADERBOARD_WINDOWS.find((w) => w.key === window)?.longLabel ?? "All Time";
  if (window === "1d") return "YESTERDAY";
  if (window === "all") return "ALL TIME";
  if (window === "year") return "YEAR TO DATE";
  if (window === "month") return "THIS MONTH";
  if (window === "quarter") return "THIS QUARTER";
  if (window.startsWith("last-")) return long.toUpperCase();
  return `LAST ${long.replace(/^Past\s+/i, "").toUpperCase()}`;
}

/** `SEP 1 – NOV 30, 2026`, or an empty string for a scope with no start. */
export function adminRecapRangeLabel(
  window: LeaderboardWindow,
  now = new Date(),
): string {
  const { start, end } = leaderboardWindowBounds(window, now);
  if (!start) return "";
  /**
   * Both ends are named as Eastern calendar days, off `YYYY-MM-DD` strings
   * rather than UTC fields read from an instant. Two bugs lived in that.
   *
   * `end` is exclusive — it is the ET midnight that *opens* the next day — so
   * the last included day is the instant before it. Printing `end` itself is
   * why Yesterday read `DEC 16 – DEC 17`.
   *
   * And a rolling window closed on `now` minus 24 hours read in UTC, which
   * names today rather than yesterday once the clock is past 7pm ET.
   */
  // The start instants are not all built on the same clock: `1d` is an ET
  // midnight, while the rolling and calendar windows are UTC-anchored
  // upstream in `leaderboardWindowStart`. Naming the start by its UTC day is
  // what the board has always shown, and this label is not the place to move
  // anyone's scope — so only the close end changes here.
  const startYmd = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, "0")}-${String(start.getUTCDate()).padStart(2, "0")}`;
  const closeYmd = end
    ? etYmd(new Date(end.getTime() - 1))
    : etYmd(etDayBounds(-1, now).start);
  const day = (ymd: string) => {
    const [, m, d] = ymd.split("-").map(Number);
    return `${MONTH_ABBR[m - 1]} ${d}`;
  };
  const year = (ymd: string) => ymd.slice(0, 4);
  // A window one day long is one date, not a range from a day to itself.
  if (startYmd === closeYmd) return `${day(startYmd)}, ${year(startYmd)}`;
  return year(startYmd) === year(closeYmd)
    ? `${day(startYmd)} – ${day(closeYmd)}, ${year(closeYmd)}`
    : `${day(startYmd)}, ${year(startYmd)} – ${day(closeYmd)}, ${year(closeYmd)}`;
}

/** `NBA LAST 30 DAYS` / `LAST 30 DAYS` when no sport is filtered. */
export function adminRecapHeadline(
  o: AdminRecapOptions,
  sportLabel: string,
): string {
  if (o.kind === "honors") return "MONTHLY HONORS";
  const period = adminRecapPeriodLabel(o.window);
  return o.sport && o.sport !== "ALL"
    ? `${sportLabel.toUpperCase()} ${period}`
    : period;
}

// ---------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------

/**
 * X's limit for a standard post. The composer counts a URL as 23 characters
 * however long it is, so the caption is measured the same way — otherwise a
 * caption that fits is reported as over, and the admin trims copy they did
 * not need to.
 */
export const X_CAPTION_LIMIT = 280;
const X_URL_WEIGHT = 23;

const URL_PATTERN = /https?:\/\/\S+/g;

/** Characters X will count for this caption. */
export function xCaptionLength(caption: string): number {
  let length = 0;
  let index = 0;
  for (const match of caption.matchAll(URL_PATTERN)) {
    length += [...caption.slice(index, match.index)].length + X_URL_WEIGHT;
    index = match.index + match[0].length;
  }
  return length + [...caption.slice(index)].length;
}

/**
 * The owners wrote one pitch line for recap captions and asked for it word
 * for word. An admin post is the site speaking in its own voice, so it ends
 * on the same sentence a capper's recap does rather than a second one
 * invented here.
 */
export const ADMIN_RECAP_PITCH = SCL_RECAP_PITCH;

export const ADMIN_RECAP_DISCLAIMER = RECAP_DISCLAIMER;

function leaderboardUrl(o: AdminRecapOptions): string {
  const params = new URLSearchParams();
  if (o.window !== "all") params.set("window", o.window);
  if (o.sport && o.sport !== "ALL") params.set("sport", o.sport);
  const qs = params.toString();
  return `https://${SCL_PUBLIC_DOMAIN}/leaderboard${qs ? `?${qs}` : ""}`;
}

function honorsUrl(): string {
  return `https://${SCL_PUBLIC_DOMAIN}/honors`;
}

/** The link a recap's caption points at — the scope the graphic claims. */
export function adminRecapUrl(o: AdminRecapOptions): string {
  return o.kind === "honors" ? honorsUrl() : leaderboardUrl(o);
}

function rowLine(row: AdminRecapRow, metric: AdminRecapMetric): string {
  const figure = metric === "roi" ? formatRoi(row.roi) : formatUnits(row.units);
  return `${row.rank}. ${row.handle} ${formatRecord(row.record.w, row.record.l, row.record.p)} ${figure}`;
}

/**
 * The two captions, written for the two places they go.
 *
 * Instagram takes the long form: the standings in full, the pitch, the
 * disclaimer and the link. X takes a short one, because it is the platform
 * with the limit — leading with the top three and the scope rather than a
 * truncated ten. Both state the same window as the graphic, so a reader
 * following either lands on the numbers the recap claimed.
 */
/**
 * Build the captions for a recap.
 *
 * `includeLink` decides whether the caption carries the leaderboard URL. It
 * defaults to true because that is what every caption did before the option
 * existed, and a saved schedule must keep posting what it posted yesterday.
 * It is a cost decision: X bills a post containing a URL at $0.20 against
 * $0.015 without.
 */
export function adminRecapCaptions(
  data: AdminRecapData,
  o: AdminRecapOptions,
  sportLabel: string,
  now = new Date(),
  includeLink = true,
): { instagram: string; x: string } {
  const range = adminRecapRangeLabel(o.window, now);
  const scope = o.sport && o.sport !== "ALL" ? sportLabel : "All sports";
  const url = includeLink ? adminRecapUrl(o) : "";

  if (o.kind === "honors") {
    const column = o.metric === "roi" ? "ROI%" : "units";
    const lines = data.honors.map(
      (h) =>
        `${h.categoryLabel}: ${h.handle} ${o.metric === "roi" ? formatRoi(h.roi) : formatUnits(h.units)}`,
    );
    const head = `🏆 ${data.honorsPeriodLabel} SCL Honors — by ${column}`;
    return {
      instagram: [
        head,
        lines.join("\n"),
        ADMIN_RECAP_PITCH,
        ADMIN_RECAP_DISCLAIMER,
        url,
      ]
        .filter(Boolean)
        .join("\n\n"),
      x: [head, lines.slice(0, 3).join("\n"), url].filter(Boolean).join("\n\n"),
    };
  }

  const title =
    o.kind === "podium"
      ? `🥇 Top 3 cappers — ${adminRecapPeriodLabel(o.window)}`
      : `📊 SCL leaderboard — ${adminRecapPeriodLabel(o.window)}`;
  const header = [title, range && `${range}`, scope].filter(Boolean).join("\n");
  const shown =
    o.kind === "podium"
      ? data.rows.slice(0, PODIUM_RECAP_ROWS)
      : data.rows.slice(0, LEADERBOARD_RECAP_ROWS);

  return {
    instagram: [
      header,
      shown.map((row) => rowLine(row, o.metric)).join("\n"),
      ADMIN_RECAP_PITCH,
      ADMIN_RECAP_DISCLAIMER,
      url,
    ]
      .filter(Boolean)
      .join("\n\n"),
    x: [
      header,
      shown
        .slice(0, PODIUM_RECAP_ROWS)
        .map((row) => rowLine(row, o.metric))
        .join("\n"),
      url,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

/**
 * The X text a schedule posts.
 *
 * A blank caption falls back to the generated one, as the editor promises. A
 * hand-written one is posted as typed, plus the link when the toggle asks for
 * it, so the price the editor quotes is the price X bills.
 */
export function scheduleCaptionX(
  schedule: Pick<AdminRecapSchedule, "captionX" | "includeLink" | "options">,
  generated = "",
): string {
  const custom = schedule.captionX.trim();
  if (!custom) return generated;
  if (!schedule.includeLink || /https?:\/\/\S/i.test(custom)) return custom;
  return `${custom}\n\n${adminRecapUrl(schedule.options)}`;
}

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

export const SCHEDULE_CADENCES = [
  "daily",
  "weekly",
  "monthly",
  "quarterly",
] as const;
export type ScheduleCadence = (typeof SCHEDULE_CADENCES)[number];

/** The latest day every month has, so a monthly post can never be skipped. */
export const SCHEDULE_MAX_DAY_OF_MONTH = 28;

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export type AdminRecapSchedule = {
  id: string;
  name: string;
  active: boolean;
  cadence: ScheduleCadence;
  /** 0–6, Sunday first. Only read when the cadence is weekly. */
  weekday: number;
  /** 1–28. Only read when the cadence is monthly or quarterly. */
  dayOfMonth: number;
  /** Minutes past midnight Eastern, so 8:30am ET is 510. */
  minuteOfDayEt: number;
  /** Inclusive ET slate days the schedule may fire between, or null. */
  startsOn: string | null;
  endsOn: string | null;
  options: AdminRecapOptions;
  captionInstagram: string;
  captionX: string;
  /**
   * Keep only cappers whose units and ROI are both positive. The owners'
   * daily board: a recap that promotes losing records promotes nothing.
   */
  positiveOnly: boolean;
  /**
   * Whether the caption carries the leaderboard link. A cost decision: X
   * bills a post containing a URL at $0.20 and one without at $0.015.
   */
  includeLink: boolean;
  lastPostedAt: string | null;
};

/**
 * Minutes past Eastern midnight for an instant.
 *
 * Lives here rather than in the cron runner so due-ness can be tested end to
 * end without a server environment.
 */
export function etMinuteOfDay(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return (hour % 24) * 60 + minute;
}

export function minuteOfDayLabel(minute: number): string {
  const h24 = Math.floor(minute / 60) % 24;
  const m = minute % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${h24 < 12 ? "am" : "pm"} ET`;
}

export function parseMinuteOfDay(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

/** `1st`, `2nd`, `3rd`, `11th`. */
export function ordinalDay(day: number): string {
  const teen = day % 100 >= 11 && day % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `${day}${suffix}`;
}

/** What a new monthly or quarterly schedule should cover: the last full one. */
export function cadenceWindow(
  cadence: ScheduleCadence,
): LeaderboardWindow | null {
  if (cadence === "monthly") return "last-month";
  if (cadence === "quarterly") return "last-quarter";
  return null;
}

function cadenceLabel(schedule: AdminRecapSchedule): string {
  switch (schedule.cadence) {
    case "daily":
      return "Every day";
    case "weekly":
      return `Every ${WEEKDAYS[schedule.weekday] ?? "Monday"}`;
    case "monthly":
      return `On the ${ordinalDay(schedule.dayOfMonth)} of every month`;
    case "quarterly":
      return `On the ${ordinalDay(schedule.dayOfMonth)} of January, April, July and October`;
  }
}

export function scheduleSummary(schedule: AdminRecapSchedule): string {
  const when = cadenceLabel(schedule);
  const window =
    schedule.startsOn || schedule.endsOn
      ? ` between ${schedule.startsOn ?? "the start"} and ${schedule.endsOn ?? "further notice"}`
      : "";
  return `${when} at ${minuteOfDayLabel(schedule.minuteOfDayEt)}${window}`;
}

/**
 * Whether a schedule should fire for an ET slate day and minute.
 *
 * Due-ness is a pure function of the schedule and the clock so the cron can
 * be tested without one. `lastPostedDay` is the ET day the schedule last
 * posted: a run that fires twice in a minute, or a cron that retries, must
 * not post the same recap twice.
 */
export function scheduleIsDue(
  schedule: AdminRecapSchedule,
  etDay: string,
  minuteOfDayEt: number,
  lastPostedDay: string | null,
): boolean {
  if (!schedule.active) return false;
  if (lastPostedDay === etDay) return false;
  if (schedule.startsOn && etDay < schedule.startsOn) return false;
  if (schedule.endsOn && etDay > schedule.endsOn) return false;
  if (minuteOfDayEt < schedule.minuteOfDayEt) return false;
  // A cron that misses its slot (a deploy, a cold start) still posts when it
  // next runs that day, rather than skipping the day entirely. It cannot run
  // away: `lastPostedDay` bounds it to one post per schedule per day.
  if (schedule.cadence === "weekly") {
    const weekday = new Date(etDay + "T12:00:00Z").getUTCDay();
    if (weekday !== schedule.weekday) return false;
  }
  if (schedule.cadence === "monthly" || schedule.cadence === "quarterly") {
    const [, month, day] = etDay.split("-").map(Number);
    if (day !== schedule.dayOfMonth) return false;
    if (schedule.cadence === "quarterly" && month % 3 !== 1) return false;
  }
  return true;
}

/** Rows a schedule would publish, after its positive-only rule. */
export function scheduleRows(
  rows: readonly AdminRecapRow[],
  schedule: Pick<AdminRecapSchedule, "positiveOnly" | "options">,
): AdminRecapRow[] {
  const limit =
    schedule.options.kind === "podium"
      ? PODIUM_RECAP_ROWS
      : LEADERBOARD_RECAP_ROWS;
  const kept = schedule.positiveOnly
    ? rows.filter((row) => row.units > 0 && row.roi > 0)
    : [...rows];
  // Ranks are the graphic's own 1..N, not the board's: a filtered board that
  // renders 1, 4, 7 reads as though six cappers were omitted for cause.
  return kept
    .slice(0, limit)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}
