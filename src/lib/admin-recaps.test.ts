import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ADMIN_RECAP_DISCLAIMER,
  adminRecapCaptions,
  adminRecapHeadline,
  adminRecapPeriodLabel,
  adminRecapRangeLabel,
  adminRecapUrl,
  defaultAdminRecapOptions,
  etMinuteOfDay,
  minuteOfDayLabel,
  parseMinuteOfDay,
  scheduleCaptionX,
  resolveAdminRecapOptions,
  resolveRecapWindow,
  scheduleIsDue,
  scheduleSummary,
  scheduleRows,
  X_CAPTION_LIMIT,
  xCaptionLength,
  type AdminRecapData,
  type AdminRecapRow,
  type AdminRecapSchedule,
} from "@/lib/admin-recaps";

const NOW = new Date("2026-12-01T17:00:00Z");

function row(rank: number, units: number, roi: number): AdminRecapRow {
  return {
    rank,
    name: `Capper ${rank}`,
    handle: `@capper${rank}`,
    record: { w: 10 + rank, l: 5, p: 1 },
    units,
    roi,
    verified: true,
  };
}

const DATA: AdminRecapData = {
  today: "2026-12-01",
  rows: [row(1, 824.04, 9.4), row(2, 511.27, 8.9), row(3, 328.65, 9.2)],
  honors: [
    {
      categoryLabel: "SUPERMAX",
      handle: "@pbssports",
      units: 126.45,
      roi: 19.7,
    },
    {
      categoryLabel: "MLB",
      handle: "@mlbanalyticspro",
      units: 84.3,
      roi: 16.4,
    },
    { categoryLabel: "NFL", handle: "@bill2266", units: 37.8, roi: 9.8 },
    { categoryLabel: "CFL", handle: "@SharpSlip", units: 28.65, roi: 7.4 },
  ],
  honorsPeriodLabel: "September 2026",
};

test("period labels read as the owners' reference graphics do", () => {
  assert.equal(adminRecapPeriodLabel("90d"), "LAST 90 DAYS");
  assert.equal(adminRecapPeriodLabel("30d"), "LAST 30 DAYS");
  assert.equal(adminRecapPeriodLabel("1d"), "YESTERDAY");
  assert.equal(adminRecapPeriodLabel("all"), "ALL TIME");
});

test("the range label closes on the last completed day", () => {
  // 90 days back from 2026-12-01, closing on yesterday, is the owners'
  // "SEP 1 - NOV 30, 2026".
  assert.equal(adminRecapRangeLabel("90d", NOW), "SEP 2 – NOV 30, 2026");
  assert.equal(adminRecapRangeLabel("all", NOW), "");
});

test("Yesterday names one day, not a range ending on today", () => {
  // `1d` is the only window with an explicit end, and that end is exclusive:
  // the ET midnight that opens today. Printing it made the owners' Yesterday
  // recap read "DEC 16 - DEC 17".
  const morning = new Date("2026-12-17T11:21:00Z"); // 6:21am ET
  assert.equal(adminRecapRangeLabel("1d", morning), "DEC 16, 2026");
});

test("an evening render still closes on yesterday", () => {
  // 8pm ET is the next UTC day. The close used to be `now` minus 24 hours
  // read in UTC, so after 7pm ET every window named today as its last day.
  const evening = new Date("2026-12-18T01:00:00Z"); // 8pm ET on the 17th
  assert.equal(adminRecapRangeLabel("1d", evening), "DEC 16, 2026");
  assert.equal(adminRecapRangeLabel("30d", evening), "NOV 18 – DEC 16, 2026");
});

test("a range spanning new year names both years", () => {
  const label = adminRecapRangeLabel("90d", new Date("2027-02-01T17:00:00Z"));
  assert.match(label, /2026 – .*2027$/);
});

test("a sport filter leads the headline", () => {
  const o = {
    ...defaultAdminRecapOptions(),
    sport: "NBA",
    window: "7d" as const,
  };
  assert.equal(adminRecapHeadline(o, "NBA"), "NBA LAST 7 DAYS");
  assert.equal(
    adminRecapHeadline({ ...o, sport: "ALL" }, "All sports"),
    "LAST 7 DAYS",
  );
});

test("the caption link carries the graphic's own scope", () => {
  const o = {
    ...defaultAdminRecapOptions(),
    window: "7d" as const,
    sport: "NBA",
  };
  assert.equal(
    adminRecapUrl(o),
    "https://sportscappersleaderboard.com/leaderboard?window=7d&sport=NBA",
  );
  assert.equal(
    adminRecapUrl({ ...o, kind: "honors" }),
    "https://sportscappersleaderboard.com/honors",
  );
});

test("Instagram takes the long caption and X stays inside the limit", () => {
  const o = defaultAdminRecapOptions();
  const { instagram, x } = adminRecapCaptions(DATA, o, "All sports", NOW);
  assert.ok(instagram.includes(ADMIN_RECAP_DISCLAIMER));
  assert.ok(instagram.includes("@capper1"));
  assert.ok(!x.includes(ADMIN_RECAP_DISCLAIMER));
  assert.ok(xCaptionLength(x) <= X_CAPTION_LIMIT);
});

test("X counts a URL as 23 characters, as the composer does", () => {
  const url = "https://sportscappersleaderboard.com/leaderboard?window=90d";
  assert.ok(url.length > 40);
  assert.equal(xCaptionLength(`ab ${url}`), 3 + 23);
});

test("an honors caption ranks by the chosen column", () => {
  const roi = adminRecapCaptions(
    DATA,
    { ...defaultAdminRecapOptions(), kind: "honors", metric: "roi" },
    "All sports",
    NOW,
  );
  assert.ok(roi.instagram.includes("by ROI%"));
  assert.ok(roi.instagram.includes("+19.7%"));
  const units = adminRecapCaptions(
    DATA,
    { ...defaultAdminRecapOptions(), kind: "honors", metric: "units" },
    "All sports",
    NOW,
  );
  assert.ok(units.instagram.includes("by units"));
  assert.ok(units.instagram.includes("126.45U"));
});

test("captions: the link toggle removes the URL and nothing else", () => {
  const options = {
    ...defaultAdminRecapOptions(),
    kind: "leaderboard" as const,
  };
  const withLink = adminRecapCaptions(DATA, options, "All sports", NOW, true);
  const without = adminRecapCaptions(DATA, options, "All sports", NOW, false);

  // The URL is what the $0.20 rate is charged for, so its absence is the
  // whole point; everything above it must survive.
  assert.ok(withLink.x.includes("https://"));
  assert.ok(!without.x.includes("https://"));
  assert.ok(!without.instagram.includes("https://"));
  assert.ok(without.x.length > 0);
  assert.ok(withLink.x.startsWith(without.x));
});

test("captions: dropping the link leaves no trailing blank lines", () => {
  // The URL is joined with "\n\n", so a naive removal would leave the caption
  // ending in whitespace that X posts verbatim.
  const without = adminRecapCaptions(
    DATA,
    { ...defaultAdminRecapOptions(), kind: "leaderboard" as const },
    "All sports",
    NOW,
    false,
  );
  assert.equal(without.x, without.x.trimEnd());
  assert.equal(without.instagram, without.instagram.trimEnd());
});

test("captions: honors keep the link by default", () => {
  const honors = adminRecapCaptions(
    DATA,
    { ...defaultAdminRecapOptions(), kind: "honors" as const },
    "All sports",
    NOW,
  );
  assert.ok(honors.x.includes("https://"));
});

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

function schedule(over: Partial<AdminRecapSchedule> = {}): AdminRecapSchedule {
  return {
    id: "s1",
    name: "Daily board",
    active: true,
    cadence: "daily",
    weekday: 1,
    dayOfMonth: 1,
    minuteOfDayEt: 510,
    startsOn: null,
    endsOn: null,
    options: defaultAdminRecapOptions(),
    captionInstagram: "",
    captionX: "",
    positiveOnly: true,
    includeLink: true,
    lastPostedAt: null,
    ...over,
  };
}

test("8:30am ET reads back as it was typed", () => {
  assert.equal(parseMinuteOfDay("08:30"), 510);
  assert.equal(minuteOfDayLabel(510), "8:30 am ET");
  assert.equal(minuteOfDayLabel(0), "12:00 am ET");
  assert.equal(minuteOfDayLabel(720), "12:00 pm ET");
  assert.equal(parseMinuteOfDay("25:00"), null);
});

test("a daily schedule fires once and only once a day", () => {
  const s = schedule();
  assert.equal(scheduleIsDue(s, "2026-12-01", 509, null), false);
  assert.equal(scheduleIsDue(s, "2026-12-01", 510, null), true);
  // A late cron still posts; a second run that day does not.
  assert.equal(scheduleIsDue(s, "2026-12-01", 700, null), true);
  assert.equal(scheduleIsDue(s, "2026-12-01", 700, "2026-12-01"), false);
  assert.equal(scheduleIsDue(s, "2026-12-02", 700, "2026-12-01"), true);
});

test("a weekly schedule only fires on its weekday and inside its dates", () => {
  // 2026-12-07 is a Monday.
  const s = schedule({ cadence: "weekly", weekday: 1 });
  assert.equal(scheduleIsDue(s, "2026-12-07", 510, null), true);
  assert.equal(scheduleIsDue(s, "2026-12-08", 510, null), false);
  const seasonal = schedule({
    cadence: "weekly",
    weekday: 1,
    startsOn: "2026-12-08",
  });
  assert.equal(scheduleIsDue(seasonal, "2026-12-07", 510, null), false);
  const ended = schedule({
    cadence: "weekly",
    weekday: 1,
    endsOn: "2026-12-01",
  });
  assert.equal(scheduleIsDue(ended, "2026-12-07", 510, null), false);
});

test("an inactive schedule never fires", () => {
  assert.equal(
    scheduleIsDue(schedule({ active: false }), "2026-12-01", 600, null),
    false,
  );
});

test("positive-only keeps winners and renumbers them 1..N", () => {
  const rows = [row(1, 10, 5), row(2, -4, -2), row(3, 8, 3)];
  const kept = scheduleRows(rows, {
    positiveOnly: true,
    options: defaultAdminRecapOptions(),
  });
  assert.deepEqual(
    kept.map((r) => [r.rank, r.handle]),
    [
      [1, "@capper1"],
      [2, "@capper3"],
    ],
  );
});

test("a podium schedule publishes three cards", () => {
  const rows = [1, 2, 3, 4, 5].map((n) => row(n, 10 - n, 5));
  const kept = scheduleRows(rows, {
    positiveOnly: false,
    options: { ...defaultAdminRecapOptions(), kind: "podium" },
  });
  assert.equal(kept.length, 3);
});

test("Eastern minute of day reads the ET clock, not the runner's zone", () => {
  // 13:30 UTC is 8:30am EST in December — the owners' example posting time.
  assert.equal(etMinuteOfDay(new Date("2026-12-01T13:30:00Z")), 8 * 60 + 30);
  // 12:30 UTC is 8:30am EDT in July, an hour earlier in UTC.
  assert.equal(etMinuteOfDay(new Date("2026-07-01T12:30:00Z")), 8 * 60 + 30);
  // Midnight ET must be 0, not 1440: some ICU builds emit hour 24.
  assert.equal(etMinuteOfDay(new Date("2026-12-01T05:00:00Z")), 0);
});

test("a weekly NFL schedule fires only on its weekday, inside its season", () => {
  const monday = schedule({
    cadence: "weekly",
    weekday: 1,
    minuteOfDayEt: 8 * 60 + 30,
    startsOn: "2026-09-01",
    endsOn: "2027-01-31",
    options: { ...defaultAdminRecapOptions(), sport: "NFL", window: "7d" },
  });
  // 2026-12-07 is a Monday; 2026-12-08 a Tuesday.
  assert.equal(scheduleIsDue(monday, "2026-12-07", 8 * 60 + 30, null), true);
  assert.equal(scheduleIsDue(monday, "2026-12-08", 8 * 60 + 30, null), false);
  // Before the posting minute, and outside the season, it stays quiet.
  assert.equal(scheduleIsDue(monday, "2026-12-07", 8 * 60 + 29, null), false);
  assert.equal(scheduleIsDue(monday, "2027-02-01", 600, null), false);
});

test("a missed slot still posts later the same day, but only once", () => {
  const daily = schedule({ minuteOfDayEt: 8 * 60 + 30 });
  assert.equal(scheduleIsDue(daily, "2026-12-07", 11 * 60, null), true);
  assert.equal(
    scheduleIsDue(daily, "2026-12-07", 11 * 60, "2026-12-07"),
    false,
  );
});

test("a schedule's X text: blank is generated, and the link follows the toggle", () => {
  const url = "https://sportscappersleaderboard.com/leaderboard?window=30d";
  assert.equal(scheduleCaptionX(schedule(), "generated"), "generated");
  const custom = schedule({ captionX: "Our top cappers" });
  assert.equal(
    scheduleCaptionX(custom, "generated"),
    `Our top cappers\n\n${url}`,
  );
  assert.equal(
    scheduleCaptionX({ ...custom, includeLink: false }, "generated"),
    "Our top cappers",
  );
  const linked = schedule({ captionX: "Join https://example.com" });
  assert.equal(
    scheduleCaptionX(linked, "generated"),
    "Join https://example.com",
  );
});

test("monthly and quarterly schedules fire once, on their day", () => {
  const monthly = schedule({ cadence: "monthly", dayOfMonth: 1 });
  assert.equal(scheduleIsDue(monthly, "2027-02-01", 510, null), true);
  assert.equal(scheduleIsDue(monthly, "2027-02-01", 509, null), false);
  assert.equal(scheduleIsDue(monthly, "2027-02-02", 510, null), false);
  assert.equal(scheduleIsDue(monthly, "2027-02-01", 600, "2027-02-01"), false);

  const quarterly = schedule({ cadence: "quarterly", dayOfMonth: 2 });
  const fired = Array.from({ length: 12 }, (_, i) => i + 1).filter((month) =>
    scheduleIsDue(
      quarterly,
      `2027-${String(month).padStart(2, "0")}-02`,
      510,
      null,
    ),
  );
  assert.deepEqual(fired, [1, 4, 7, 10]);
  assert.match(scheduleSummary(monthly), /^On the 1st of every month at 8:30/);
  assert.match(
    scheduleSummary(quarterly),
    /^On the 2nd of January, April, July and October/,
  );
});

test("on the first day of a period a recap covers the one that just ended", () => {
  const now = new Date("2027-01-01T13:05:00Z");
  const label = (window: "month" | "quarter" | "year") =>
    adminRecapRangeLabel(resolveRecapWindow(window, "2027-01-01"), now);
  assert.equal(label("year"), "JAN 1 – DEC 31, 2026");
  assert.equal(label("quarter"), "OCT 1 – DEC 31, 2026");
  assert.equal(label("month"), "DEC 1 – DEC 31, 2026");

  // From the second day on, the current period has a completed day to show.
  assert.equal(resolveRecapWindow("year", "2027-01-02"), "year");
  // A mid-year month start moves the month only.
  assert.equal(resolveRecapWindow("month", "2027-02-01"), "last-month");
  assert.equal(resolveRecapWindow("quarter", "2027-02-01"), "quarter");
  assert.equal(resolveRecapWindow("30d", "2027-01-01"), "30d");

  // The caption, its range and its link all name the resolved period.
  const caption = adminRecapCaptions(
    DATA,
    resolveAdminRecapOptions(
      { ...defaultAdminRecapOptions(), window: "year" },
      "2027-01-01",
    ),
    "All sports",
    now,
  ).x;
  assert.match(caption, /LAST YEAR\nJAN 1 – DEC 31, 2026/);
  assert.match(caption, /window=last-year/);
});
