import assert from "node:assert/strict";
import test from "node:test";
import {
  bestRecap,
  defaultRecapOptions,
  isRecapDate,
  recapDay,
  recapRange,
  summarizeRecap,
  type RecapData,
  type RecapPosition,
} from "@/lib/recaps";
import { computeCapperStats } from "@/lib/stats";
import { recapCaption } from "@/lib/recap-graphic";
import { buildRecapPositions } from "@/lib/recap-positions";

const rows: RecapPosition[] = [
  {
    date: "2026-12-08",
    sport: "NBA",
    outcome: "WIN",
    verified: true,
    units: 2,
    profitUnits: 1.82,
  },
  {
    date: "2026-12-08",
    sport: "NFL",
    outcome: "LOSS",
    verified: false,
    units: 1,
    profitUnits: -1,
  },
  {
    date: "2026-12-07",
    sport: "NBA",
    outcome: "PUSH",
    verified: true,
    units: 1,
    profitUnits: 0,
  },
  {
    date: "2026-11-01",
    sport: "NBA",
    outcome: "WIN",
    verified: true,
    units: 1,
    profitUnits: 1,
  },
];
const data: RecapData = {
  userId: "one",
  name: "One",
  handle: "one",
  avatarUrl: null,
  today: "2026-12-09",
  positions: rows,
  career: computeCapperStats(rows, {
    wins: 20,
    losses: 10,
    pushes: 0,
    stakedUnits: 30,
    units: 8,
  }),
  careerBySport: [
    {
      sport: "NBA",
      stats: computeCapperStats(rows.filter((p) => p.sport === "NBA")),
    },
  ],
  hasLegacy: true,
};
test("recap windows use completed ET days across month, year and leap boundaries", () => {
  const o = defaultRecapOptions(data.today);
  assert.deepEqual(recapRange({ ...o, period: "7" }, data.today), [
    "2026-12-02",
    "2026-12-08",
  ]);
  assert.deepEqual(recapRange({ ...o, period: "yesterday" }, "2026-01-01"), [
    "2025-12-31",
    "2025-12-31",
  ]);
  assert.deepEqual(recapRange({ ...o, period: "7" }, "2026-03-02"), [
    "2026-02-23",
    "2026-03-01",
  ]);
  assert.deepEqual(
    recapRange({ ...o, kind: "calendar", month: "2028-02" }, "2028-02-29"),
    ["2028-02-01", "2028-02-29"],
  );
  assert.equal(recapDay(new Date("2026-12-09T01:00:00Z")), "2026-12-08");
  assert.equal(recapDay(new Date("2026-07-09T03:00:00Z")), "2026-07-08");
});
test("sport and timeframe filters drive shared unit, record and ROI math", () => {
  const o = defaultRecapOptions(data.today),
    s = summarizeRecap(data, { ...o, sport: "NBA" });
  assert.equal(s.stats.wins, 1);
  assert.equal(s.stats.pushes, 1);
  assert.equal(s.stats.stakedUnits, 3);
  assert.equal(s.stats.units, 1.82);
  assert.equal(s.stats.roi, (1.82 / 3) * 100);
  assert.equal(s.coverage, "");
});
test("only an imported-totals recap carries a coverage note", () => {
  const o = defaultRecapOptions(data.today);
  // Two notes the owner removed: "Settled SCL positions - pending and void
  // excluded" said nothing (every recap is settled positions), and "Dated
  // settled picks only; undated legacy totals excluded" described the normal
  // case. Neither may come back through the graphic, caption or studio.
  const clean: RecapData = { ...data, hasLegacy: false };
  assert.equal(summarizeRecap(clean, o).coverage, "");
  assert.equal(summarizeRecap(clean, { ...o, period: "all" }).coverage, "");
  assert.equal(summarizeRecap(data, o).coverage, "");
  // An all-time recap really does fold in imported totals, so it says so.
  assert.equal(
    summarizeRecap(data, { ...o, period: "all" }).coverage,
    "Includes imported career totals",
  );
});
test("independent verification applies only to a complete verified recap", () => {
  const o = defaultRecapOptions(data.today);
  assert.equal(
    summarizeRecap(data, { ...o, sport: "NBA" }).independentlyVerified,
    true,
  );
  assert.equal(summarizeRecap(data, o).independentlyVerified, false);
  assert.equal(
    summarizeRecap(data, { ...o, sport: "NHL" }).independentlyVerified,
    false,
  );
  assert.equal(
    summarizeRecap(data, { ...o, period: "all", sport: "NBA" })
      .independentlyVerified,
    false,
  );
  assert.equal(
    summarizeRecap(data, { ...o, kind: "calendar", month: "2026-11" })
      .independentlyVerified,
    true,
  );
});
test("all-time includes career carry while dated windows never distribute it into days", () => {
  const o = defaultRecapOptions(data.today);
  assert.equal(summarizeRecap(data, { ...o, period: "all" }).stats.wins, 22);
  const calendar = summarizeRecap(data, {
    ...o,
    kind: "calendar",
    month: "2026-12",
  });
  assert.equal(calendar.stats.wins, 1);
  assert(Math.abs(calendar.days[7].stats.units - 0.82) < 1e-10);
  assert.equal(calendar.days.length, 31);
  assert.equal(
    calendar.days.reduce((n, d) => n + d.stats.units, 0),
    calendar.stats.units,
  );
});
test("individual-sport career uses assembled sport history and empty sport is zero", () => {
  const o = { ...defaultRecapOptions(data.today), period: "all" as const };
  assert.equal(summarizeRecap(data, { ...o, sport: "NBA" }).stats.wins, 2);
  assert.equal(summarizeRecap(data, { ...o, sport: "NHL" }).stats.settled, 0);
});
test("best recap respects metric and sample threshold", () => {
  const o = defaultRecapOptions(data.today);
  assert.equal(bestRecap(data, o, "units", 10)?.period, "all");
  assert.equal(bestRecap(data, o, "roi", 1000), null);
  const b = bestRecap(data, o, "winPct", 1);
  assert(b);
  assert(b.summary.stats.settled >= 1);
});
test("invalid and reversed custom ranges and future end dates are rejected", () => {
  const o = { ...defaultRecapOptions(data.today), period: "custom" as const };
  assert.equal(isRecapDate("2026-02-30"), false);
  assert.equal(isRecapDate("bad"), false);
  assert.throws(() =>
    recapRange({ ...o, from: "2026-12-10", to: "2026-12-01" }, data.today),
  );
  assert.throws(() => recapRange({ ...o, to: "2027-01-01" }, data.today));
  assert.throws(() =>
    recapRange({ ...o, kind: "calendar", month: "" }, data.today),
  );
});
test("caption toggles omit their metrics, but never the date", () => {
  const o = defaultRecapOptions(data.today);
  o.visible = { sport: false, units: false, record: false, roi: false };
  const caption = recapCaption(data, o, summarizeRecap(data, o), "NBA");
  assert.doesNotMatch(caption, /ROI|net|W–L|NBA/);
  // The owner removed the date toggle: every recap states its own period.
  assert.match(caption, /Last 30 days recap/);
  assert.match(caption, /2026-/);
  // ...without the timezone suffix, and without the dated-picks caveat.
  assert.doesNotMatch(caption, /\(ET\)/);
  assert.doesNotMatch(caption, /undated legacy totals excluded/);
  const calendar = { ...o, kind: "calendar" as const };
  const calendarCaption = recapCaption(
    data,
    calendar,
    summarizeRecap(data, calendar),
    "NBA",
  );
  assert.match(calendarCaption, /recap —/);
  assert.match(caption, /cappers\/one/);
});
test("the caption closes with the pitch and a link to the recap's own window", () => {
  const o = defaultRecapOptions(data.today);
  const caption = recapCaption(data, o, summarizeRecap(data, o), "NBA");
  assert.match(caption, /Track your picks, build your record, get discovered/);
  // The link must land on the period the graphic claims, not the capper's
  // default scope — "Last 30 days" on the card, 30D on the profile.
  assert.match(caption, /\/cappers\/one\?window=30d$/);
  for (const [period, window] of [
    ["yesterday", "1d"],
    ["7", "7d"],
    ["90", "90d"],
    ["ytd", "ytd"],
    ["all", "all"],
  ] as const) {
    const scoped = { ...o, period };
    assert.match(
      recapCaption(data, scoped, summarizeRecap(data, scoped), "NBA"),
      new RegExp(`\\?window=${window}$`),
      period,
    );
  }
  // A custom range and a month have no profile equivalent, so they link bare.
  for (const scoped of [
    { ...o, period: "custom" as const, from: "2026-11-01", to: "2026-11-30" },
    { ...o, kind: "calendar" as const },
  ])
    assert.doesNotMatch(
      recapCaption(data, scoped, summarizeRecap(data, scoped), "NBA"),
      /window=/,
    );
});
test("parlays count once on the last-leg slate day; pending, void and ungraded profit are excluded", () => {
  const base = {
    createdAt: new Date("2026-12-01T12:00:00Z"),
    units: 1,
    profitUnits: 2,
    outcome: "WIN" as const,
    verificationTier: "VERIFIED" as const,
  };
  const list = buildRecapPositions([
    {
      ...base,
      kind: "parlay",
      legs: [
        { sport: "NBA", eventStartsAt: new Date("2026-12-07T23:00:00Z") },
        { sport: "NFL", eventStartsAt: new Date("2026-12-09T01:00:00Z") },
      ],
    },
    {
      ...base,
      kind: "play",
      sport: "NBA",
      eventStartsAt: null,
      outcome: "PENDING",
    },
    {
      ...base,
      kind: "play",
      sport: "NBA",
      eventStartsAt: null,
      outcome: "VOID",
    },
    {
      ...base,
      kind: "play",
      sport: "NBA",
      eventStartsAt: null,
      profitUnits: null,
    },
  ]);
  assert.equal(list.length, 1);
  assert.equal(list[0].sport, "CROSS_SPORTS");
  assert.equal(list[0].verified, true);
  assert.equal(list[0].date, "2026-12-08");
  assert.equal(computeCapperStats(list).wins, 1);
});
test("legacy receipts with no fixture date retain their log date; single-sport parlays stay in that sport", () => {
  const base = {
    createdAt: new Date("2026-11-02T01:00:00Z"),
    units: 1,
    profitUnits: 0,
    outcome: "PUSH" as const,
    verificationTier: "SELF_REPORTED" as const,
  };
  const list = buildRecapPositions([
    { ...base, kind: "play", sport: "TENNIS", eventStartsAt: null },
    {
      ...base,
      kind: "parlay",
      legs: [
        { sport: "NBA", eventStartsAt: null },
        { sport: "NBA", eventStartsAt: null },
      ],
    },
  ]);
  assert.equal(list[0].date, "2026-11-01");
  assert.equal(list[0].verified, false);
  assert.equal(list[1].sport, "NBA");
});

test("YTD includes January 1 and an in-progress calendar counts only dates through today", () => {
  const options = defaultRecapOptions(data.today);
  assert.deepEqual(recapRange({ ...options, period: "ytd" }, "2027-01-01"), [
    "2027-01-01",
    "2027-01-01",
  ]);
  assert.throws(
    () =>
      recapRange(
        { ...options, kind: "calendar", month: "2027-01" },
        data.today,
      ),
    /earlier month/,
  );
  const future = { ...rows[0], date: "2026-12-10" };
  const fixture = { ...data, positions: [future, ...rows] };
  const calendar = { ...options, kind: "calendar" as const, month: "2026-12" };
  const summary = summarizeRecap(fixture, calendar);
  assert.equal(summary.days.length, 31);
  assert.equal(summary.days[9].stats.settled, 0);
  assert.match(
    recapCaption(fixture, calendar, summary, "All sports"),
    /2026-12-01 to 2026-12-09/,
  );
});
test("push-only records do not qualify for best win percentage", () => {
  const options = defaultRecapOptions(data.today);
  const pushes = rows.filter((row) => row.outcome === "PUSH");
  const fixture = {
    ...data,
    positions: pushes,
    career: computeCapperStats(pushes),
    careerBySport: [],
  };
  assert.equal(bestRecap(fixture, options, "winPct", 1), null);
  assert(bestRecap(fixture, options, "units", 1));
});

test("caption displays tiny residual units and ROI as unsigned zero", () => {
  const options = defaultRecapOptions(data.today);
  const summary = summarizeRecap(data, options);
  summary.stats = { ...summary.stats, units: -0.000001, roi: 0.0001 };
  const caption = recapCaption(data, options, summary, "All sports");
  assert.match(caption, /^0U net$/m);
  assert.match(caption, /^0.0% ROI$/m);
});
