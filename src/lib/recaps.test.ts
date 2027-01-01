import assert from "node:assert/strict";
import test from "node:test";
import {
  bestRecap,
  defaultRecapOptions,
  isRecapDate,
  recapDay,
  RECAP_CALENDAR_DAY_LIMIT,
  recapPickCount,
  recapRange,
  type RecapOptions,
  RECAP_PICK_MINIMUM,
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
    selection: "Boston Celtics -3.5",
  },
  {
    date: "2026-12-08",
    sport: "NFL",
    outcome: "LOSS",
    verified: false,
    units: 1,
    profitUnits: -1,
    selection: "Kansas City Chiefs ML",
  },
  {
    date: "2026-12-07",
    sport: "NBA",
    outcome: "PUSH",
    verified: true,
    units: 1,
    profitUnits: 0,
    selection: "Under 221.5",
  },
  {
    date: "2026-11-01",
    sport: "NBA",
    outcome: "WIN",
    verified: true,
    units: 1,
    profitUnits: 1,
    selection: "Jayson Tatum Over 27.5 Points",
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
  placements: [],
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
    selection: "Boston Celtics -3.5",
    market: "spread",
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
    selection: "Alcaraz -1.5 sets",
    market: "spread",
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
  assert.deepEqual(recapRange({ ...options, period: "ytd" }, "2027-01-02"), [
    "2027-01-01",
    "2027-01-02",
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

test("a pick log lists the newest picks first, clamped to what its format holds", () => {
  const log = { ...defaultRecapOptions(data.today), kind: "picks" as const };
  // The window holds four picks; asking for three takes the newest three,
  // and two on one slate keep the order they were logged in.
  const three = summarizeRecap(data, {
    ...log,
    period: "all",
    picks: 3,
  }).picks;
  assert.deepEqual(
    three.map((p) => [p.date, p.selection]),
    [
      ["2026-12-08", "Boston Celtics -3.5"],
      ["2026-12-08", "Kansas City Chiefs ML"],
      ["2026-12-07", "Under 221.5"],
    ],
  );
  // Asking for more than the window holds is not an error: it shows them all.
  assert.equal(
    summarizeRecap(data, { ...log, period: "all", picks: 12 }).picks.length,
    4,
  );
  // The format is the ceiling. Square holds 8, so a square card asking for
  // 12 draws 8 - and the other two kinds never fill the list at all.
  assert.equal(recapPickCount({ ...log, format: "square", picks: 12 }), 8);
  assert.equal(recapPickCount({ ...log, format: "portrait", picks: 12 }), 12);
  assert.equal(recapPickCount({ ...log, format: "story", picks: 99 }), 14);
  // A count below the floor, or no count at all, still produces a card.
  assert.equal(recapPickCount({ ...log, picks: 0 }), RECAP_PICK_MINIMUM);
  assert.equal(recapPickCount({ ...log, picks: Number.NaN }), 6);
  for (const kind of ["performance", "calendar"] as const)
    assert.deepEqual(summarizeRecap(data, { ...log, kind }).picks, []);
});
test("a pick log respects the sport filter and its own timeframe", () => {
  const log = {
    ...defaultRecapOptions(data.today),
    kind: "picks" as const,
    period: "all" as const,
    picks: 12,
  };
  assert.deepEqual(
    summarizeRecap(data, { ...log, sport: "NFL" }).picks.map(
      (p) => p.selection,
    ),
    ["Kansas City Chiefs ML"],
  );
  // Yesterday is 2026-12-08: the November pick is out of the window.
  assert.equal(
    summarizeRecap(data, { ...log, period: "yesterday" }).picks.length,
    2,
  );
});
test("the pick log names a play by its selection and a parlay by its shape", () => {
  const base = {
    createdAt: new Date("2026-12-01T12:00:00Z"),
    units: 1,
    profitUnits: 1,
    outcome: "WIN" as const,
    verificationTier: "VERIFIED" as const,
  };
  const list = buildRecapPositions([
    {
      ...base,
      kind: "play",
      sport: "NBA",
      eventStartsAt: null,
      // A board prop stores the stat in `market`, never in the selection,
      // so a row would otherwise read "Over 21.5" of nothing.
      selection: "Davion Mitchell Over 21.5",
      market: "Pts+Ast",
    },
    {
      ...base,
      kind: "parlay",
      legs: [
        { sport: "NBA", eventStartsAt: null },
        { sport: "NBA", eventStartsAt: null },
        { sport: "NBA", eventStartsAt: null },
      ],
    },
    // Nothing to name it by: the market is the honest remainder.
    {
      ...base,
      kind: "play",
      sport: "NBA",
      eventStartsAt: null,
      selection: "  ",
      market: "SPREAD",
    },
  ]);
  assert.deepEqual(
    list.map((p) => p.selection),
    ["Davion Mitchell Over 21.5 Points + Assists", "3-leg parlay", "SPREAD"],
  );
});

test("a calendar covers a month, a rolling span, or set dates", () => {
  const cal = { ...defaultRecapOptions(data.today), kind: "calendar" as const };
  // A month is unchanged: the whole month, whatever today is.
  assert.deepEqual(recapRange({ ...cal, month: "2026-11" }, data.today), [
    "2026-11-01",
    "2026-11-30",
  ]);
  // A span is N completed slate days ending yesterday, the same rule every
  // other rolling window uses.
  assert.deepEqual(recapRange({ ...cal, calendarSpan: "14" }, "2026-12-09"), [
    "2026-11-25",
    "2026-12-08",
  ]);
  assert.deepEqual(recapRange({ ...cal, calendarSpan: "56" }, "2026-12-09"), [
    "2026-10-14",
    "2026-12-08",
  ]);
  // Set dates work on a calendar too, and are validated like any other.
  assert.deepEqual(
    recapRange(
      { ...cal, calendarSpan: "custom", from: "2026-11-02", to: "2026-11-15" },
      "2026-12-09",
    ),
    ["2026-11-02", "2026-11-15"],
  );
  assert.throws(() =>
    recapRange(
      { ...cal, calendarSpan: "custom", from: "2026-11-15", to: "2026-11-02" },
      "2026-12-09",
    ),
  );
  assert.throws(() =>
    recapRange(
      { ...cal, calendarSpan: "custom", from: "2026-11-02", to: "2027-01-01" },
      "2026-12-09",
    ),
  );
  // Longer than the grid can hold keeps the most recent days rather than
  // drawing cells too small for a date and its units.
  const [start, end] = recapRange(
    { ...cal, calendarSpan: "custom", from: "2026-01-01", to: "2026-11-30" },
    "2026-12-09",
  );
  assert.equal(end, "2026-11-30");
  assert.equal(start, "2026-10-06");
  assert.equal(
    summarizeRecap(
      { ...data, today: "2026-12-09" },
      { ...cal, calendarSpan: "custom", from: "2026-01-01", to: "2026-11-30" },
    ).days.length,
    RECAP_CALENDAR_DAY_LIMIT,
  );
});
test("a calendar span numbers its days from their own months", () => {
  const cal = {
    ...defaultRecapOptions("2026-12-09"),
    kind: "calendar" as const,
    calendarSpan: "custom" as const,
    from: "2026-10-29",
    to: "2026-11-03",
  };
  const { days, title } = summarizeRecap({ ...data, today: "2026-12-09" }, cal);
  // Six cells, numbered 29, 30, 31, 1, 2, 3. Before this the grid placed a
  // cell by its day number, so the second month landed on the first.
  assert.deepEqual(
    days.map((d) => [d.date, d.day]),
    [
      ["2026-10-29", 29],
      ["2026-10-30", 30],
      ["2026-10-31", 31],
      ["2026-11-01", 1],
      ["2026-11-02", 2],
      ["2026-11-03", 3],
    ],
  );
  assert.equal(title, "Oct 29 – Nov 3 2026");
  // Inside one month the month name is not repeated.
  assert.equal(
    summarizeRecap(
      { ...data, today: "2026-12-09" },
      {
        ...cal,
        from: "2026-11-01",
        to: "2026-11-28",
      },
    ).title,
    "Nov 1 – 28 2026",
  );
  // A month still reads as its month, not as a range.
  assert.equal(
    summarizeRecap(
      { ...data, today: "2026-12-09" },
      {
        ...cal,
        calendarSpan: "month",
        month: "2026-11",
      },
    ).title,
    "November 2026",
  );
});

test("monthly and quarterly periods, and what they cover on their first day", () => {
  const o = defaultRecapOptions("2027-02-15");
  const range = (period: RecapOptions["period"], today: string) =>
    recapRange({ ...o, period }, today);
  assert.deepEqual(range("month", "2027-02-15"), ["2027-02-01", "2027-02-15"]);
  assert.deepEqual(range("last-month", "2027-03-15"), [
    "2027-02-01",
    "2027-02-28",
  ]);
  assert.deepEqual(range("quarter", "2027-02-15"), [
    "2027-01-01",
    "2027-02-15",
  ]);
  assert.deepEqual(range("last-quarter", "2027-02-15"), [
    "2026-10-01",
    "2026-12-31",
  ]);
  assert.deepEqual(range("last-year", "2027-02-15"), [
    "2026-01-01",
    "2026-12-31",
  ]);
  // January 1: nothing of the new period is complete, so each one reports
  // the period that just ended.
  assert.deepEqual(range("ytd", "2027-01-01"), ["2026-01-01", "2026-12-31"]);
  assert.deepEqual(range("quarter", "2027-01-01"), [
    "2026-10-01",
    "2026-12-31",
  ]);
  assert.deepEqual(range("month", "2027-01-01"), ["2026-12-01", "2026-12-31"]);
  const summary = summarizeRecap(
    { ...data, today: "2027-01-01" },
    { ...o, period: "ytd" },
  );
  assert.equal(summary.title, "Last year");
  assert(summary.stats.settled > 0);
});
