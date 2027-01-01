import assert from "node:assert/strict";
import test from "node:test";

import {
  allowedExpandedMarkets,
  canReserveOddsCredits,
  DEFAULT_ODDS_CONTROL_CONFIG,
  defaultSportControl,
  estimatedRunCredits,
  expandedMarketLabel,
  expandedMarketGroups,
  isMissingOddsControlStorageError,
  LEGACY_SCHEDULED_SPORTS,
  ODDS_CONTROL_SPORTS,
  selectionAllowedForMarkets,
} from "@/lib/odds-control";
import { propMarketKeysWithAlternates } from "@/lib/odds-verify";
import {
  oddsControlSettingsSchema,
  oddsRunRequestSchema,
} from "@/lib/schemas/odds-control.schema";

test("default owner controls validate against the supported market registry", () => {
  const parsed = oddsControlSettingsSchema.safeParse({
    ...DEFAULT_ODDS_CONTROL_CONFIG,
    sports: ODDS_CONTROL_SPORTS.map((sport) => {
      const {
        nextSurfaceRunAt: _nextSurfaceRunAt,
        nextExpandedRunAt: _nextExpandedRunAt,
        lastSurfaceRunAt: _lastSurfaceRunAt,
        lastExpandedRunAt: _lastExpandedRunAt,
        ...control
      } = defaultSportControl(sport);
      return control;
    }),
  });
  assert.equal(parsed.success, true);
});

test("default managed footprint cannot silently add paid sports", () => {
  for (const sport of ODDS_CONTROL_SPORTS) {
    const control = defaultSportControl(sport);
    assert.equal(control.enabled, LEGACY_SCHEDULED_SPORTS.has(sport));
    assert.equal(control.surfaceEnabled, LEGACY_SCHEDULED_SPORTS.has(sport));
  }
  assert.deepEqual([...LEGACY_SCHEDULED_SPORTS].sort(), [
    "MLB",
    "NBA",
    "NCAAB",
    "NFL",
    "NHL",
    "SOCCER",
    "TENNIS",
    "WNBA",
  ]);
});

test("expanded groups cover every supported market exactly through their union", () => {
  for (const sport of ODDS_CONTROL_SPORTS) {
    const grouped = new Set(
      expandedMarketGroups(sport).flatMap((group) => group.markets),
    );
    assert.deepEqual([...grouped].sort(), allowedExpandedMarkets(sport).sort());
  }
});

test("NCAAF dashboard exposes only the requested alternate spreads and totals", () => {
  assert.deepEqual(expandedMarketGroups("NCAAF"), [
    {
      id: "alternate-game-lines",
      label: "Alternate game lines",
      description: "Alternate spreads and totals for the full game.",
      markets: ["alternate_spreads", "alternate_totals"],
    },
  ]);

  const defaults = defaultSportControl("NCAAF");
  assert.equal(defaults.expandedEnabled, false);
  assert.equal(defaults.maxEventsPerRun, 200);
  // NCAAF has no half lines on its request list, so none reach the defaults.
  assert.deepEqual(defaults.expandedMarkets, [
    "alternate_spreads",
    "alternate_totals",
  ]);
});

test("NCAAB launches with standard lines and the two expanded ladders", () => {
  assert.deepEqual(expandedMarketGroups("NCAAB"), [
    {
      id: "alternate-game-lines",
      label: "Alternate game lines",
      description: "Alternate spreads and totals for the full game.",
      markets: ["alternate_spreads", "alternate_totals"],
    },
    {
      id: "team-totals",
      label: "Team totals",
      description: "Featured and alternate team-total ladders.",
      markets: ["team_totals", "alternate_team_totals"],
    },
    {
      id: "period-lines",
      label: "Period and half lines",
      description: "First innings, first half, and other supported segments.",
      markets: [
        "h2h_h1",
        "spreads_h1",
        "alternate_spreads_h1",
        "totals_h1",
        "alternate_totals_h1",
      ],
    },
  ]);

  const defaults = defaultSportControl("NCAAB");
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.surfaceEnabled, true);
  assert.equal(defaults.expandedEnabled, true);
  assert.equal(defaults.maxEventsPerRun, 200);
  // The featured first-half lines ship ON: a capper opening a college game
  // should find the half priced without an owner first toggling anything.
  // The alternate half rungs are offered above but stay off.
  assert.deepEqual(defaults.expandedMarkets, [
    "alternate_spreads",
    "alternate_totals",
    "team_totals",
    "h2h_h1",
    "spreads_h1",
    "totals_h1",
  ]);
  // Production's per-run limit is 1,200. A default that reserves more is
  // refused before it buys anything, which darkens every college market.
  assert.ok(
    estimatedRunCredits({
      sport: "NCAAB",
      tier: "expanded",
      markets: defaults.expandedMarkets,
      leagues: [],
      maxEventsPerRun: defaults.maxEventsPerRun,
    }) <= 1_200,
  );
});

test("NFL dashboard exposes opt-in alt lines and team totals off by default", () => {
  const groups = expandedMarketGroups("NFL");
  const alts = groups.find((group) => group.id === "alternate-game-lines");
  const teamTotals = groups.find((group) => group.id === "team-totals");
  assert.ok(alts);
  assert.deepEqual(alts.markets, ["alternate_spreads", "alternate_totals"]);
  assert.ok(teamTotals);
  assert.deepEqual(teamTotals.markets, [
    "team_totals",
    "alternate_team_totals",
  ]);

  const defaults = defaultSportControl("NFL");
  assert.equal(defaults.expandedEnabled, true);
  assert.equal(defaults.expandedMarkets.includes("alternate_spreads"), false);
  assert.equal(defaults.expandedMarkets.includes("alternate_totals"), false);
  assert.equal(defaults.expandedMarkets.includes("team_totals"), false);
  assert.equal(
    defaults.expandedMarkets.includes("alternate_team_totals"),
    false,
  );
  assert.ok(defaults.expandedMarkets.includes("player_pass_yds"));
  assert.ok(defaults.expandedMarkets.includes("h2h_h1"));
});

test("NFL exposes Anytime Touchdown as its own safe owner-controlled market", () => {
  const playerProps = expandedMarketGroups("NFL").find(
    (group) => group.id === "player-props",
  );
  assert.ok(playerProps);
  assert.ok(playerProps.markets.includes("player_anytime_td"));
  assert.equal(expandedMarketLabel("player_anytime_td"), "Anytime Touchdown");
  assert.deepEqual(propMarketKeysWithAlternates("player_anytime_td"), [
    "player_anytime_td",
  ]);
});

test("every supported market has a non-technical dashboard label", () => {
  for (const sport of ODDS_CONTROL_SPORTS) {
    for (const market of allowedExpandedMarkets(sport)) {
      const label = expandedMarketLabel(market);
      assert.ok(label.length > 0);
      assert.equal(
        label.includes("_"),
        false,
        `${market} leaked into its label`,
      );
    }
  }
});

test("cost preview is a conservative upper bound for surface and expanded runs", () => {
  assert.equal(
    estimatedRunCredits({
      sport: "MLB",
      tier: "surface",
      markets: ["h2h", "spreads", "totals"],
      leagues: [],
      maxEventsPerRun: 20,
    }),
    3,
  );
  assert.equal(
    estimatedRunCredits({
      sport: "SOCCER",
      tier: "surface",
      markets: ["h2h", "spreads", "totals"],
      leagues: ["EPL", "MLS"],
      maxEventsPerRun: 80,
    }),
    6,
  );
  assert.equal(
    estimatedRunCredits({
      sport: "MLB",
      tier: "expanded",
      markets: ["alternate_spreads", "alternate_totals"],
      leagues: [],
      maxEventsPerRun: 12,
    }),
    // DraftKings publishes MLB alternate rungs under the featured keys, so
    // two owner toggles buy four provider markets per event.
    48,
  );
  assert.equal(
    estimatedRunCredits({
      sport: "NCAAF",
      tier: "expanded",
      markets: ["alternate_spreads", "alternate_totals"],
      leagues: [],
      maxEventsPerRun: 20,
    }),
    800,
  );
  assert.equal(
    estimatedRunCredits({
      sport: "NCAAB",
      tier: "expanded",
      markets: ["alternate_spreads", "alternate_totals"],
      leagues: [],
      maxEventsPerRun: 20,
    }),
    400,
  );
});

test("credit reservations enforce local limits and a current provider reserve", () => {
  const now = new Date("2026-08-29T12:00:00.000Z");
  const baseline = {
    todayCredits: 100,
    weekCredits: 200,
    monthCredits: 300,
    reservedCredits: 20,
    estimatedCredits: 30,
    dailyLimit: 1_000,
    weeklyLimit: 2_000,
    monthlyLimit: 3_000,
    perRunLimit: 1_000,
    providerRemaining: 1_100,
    providerBalanceUpdatedAt: now,
    providerReserve: 1_000,
    now,
  };
  assert.equal(canReserveOddsCredits(baseline), true);
  assert.equal(
    canReserveOddsCredits({ ...baseline, providerRemaining: 1_049 }),
    false,
  );
  assert.equal(canReserveOddsCredits({ ...baseline, dailyLimit: 149 }), false);
  assert.equal(canReserveOddsCredits({ ...baseline, weeklyLimit: 249 }), false);
  assert.equal(canReserveOddsCredits({ ...baseline, perRunLimit: 29 }), false);
  assert.equal(
    canReserveOddsCredits({ ...baseline, monthlyLimit: 349 }),
    false,
  );
});

test("an old key balance cannot permanently block a replacement key", () => {
  const now = new Date("2026-08-29T12:00:00.000Z");
  assert.equal(
    canReserveOddsCredits({
      todayCredits: 0,
      weekCredits: 0,
      monthCredits: 0,
      reservedCredits: 0,
      estimatedCredits: 3,
      dailyLimit: 100,
      weeklyLimit: 500,
      monthlyLimit: 1_000,
      perRunLimit: 100,
      providerRemaining: 0,
      providerBalanceUpdatedAt: new Date("2026-08-28T11:59:59.999Z"),
      providerReserve: 100,
      now,
    }),
    true,
  );
});

test("disabled cached alternate lines cannot remain publishable", () => {
  assert.equal(
    selectionAllowedForMarkets(
      {
        label: "Away +1.5",
        market: "Spread",
        selection: "Away +1.5",
        side: "Away",
        line: 1.5,
        featured: false,
        oddsAmerican: -110,
      },
      ["spreads"],
    ),
    false,
  );
  assert.equal(
    selectionAllowedForMarkets(
      {
        label: "Away -1.5",
        market: "Spread",
        selection: "Away -1.5",
        side: "Away",
        line: -1.5,
        featured: true,
        oddsAmerican: -110,
      },
      ["spreads"],
    ),
    true,
  );
});

test("invalid limits and unsupported markets fail closed", () => {
  const sports = ODDS_CONTROL_SPORTS.map((sport) => {
    const {
      nextSurfaceRunAt: _nextSurfaceRunAt,
      nextExpandedRunAt: _nextExpandedRunAt,
      lastSurfaceRunAt: _lastSurfaceRunAt,
      lastExpandedRunAt: _lastExpandedRunAt,
      ...control
    } = defaultSportControl(sport);
    return sport === "NFL"
      ? { ...control, surfaceMarkets: ["player_touchdowns"] }
      : control;
  });
  const parsed = oddsControlSettingsSchema.safeParse({
    ...DEFAULT_ODDS_CONTROL_CONFIG,
    managedSchedulingEnabled: true,
    dailyCreditLimit: 2_000,
    weeklyCreditLimit: 1_000,
    sports,
  });
  assert.equal(parsed.success, false);
});

test("tampered duplicate markets and league controls fail validation", () => {
  const sports = ODDS_CONTROL_SPORTS.map((sport) => {
    const {
      nextSurfaceRunAt: _nextSurfaceRunAt,
      nextExpandedRunAt: _nextExpandedRunAt,
      lastSurfaceRunAt: _lastSurfaceRunAt,
      lastExpandedRunAt: _lastExpandedRunAt,
      ...control
    } = defaultSportControl(sport);
    if (sport === "MLB") {
      return { ...control, surfaceMarkets: ["h2h", "h2h"] };
    }
    if (sport === "TENNIS") {
      return { ...control, leagues: ["bad tour key"] };
    }
    return control;
  });
  const parsed = oddsControlSettingsSchema.safeParse({
    ...DEFAULT_ODDS_CONTROL_CONFIG,
    sports,
  });
  assert.equal(parsed.success, false);
});

test("only a missing control-table error permits legacy rollout behavior", () => {
  assert.equal(isMissingOddsControlStorageError({ code: "P2021" }), true);
  assert.equal(
    isMissingOddsControlStorageError(
      new Error('relation "scl.OddsControlConfig" does not exist'),
    ),
    true,
  );
  assert.equal(isMissingOddsControlStorageError({ code: "P1001" }), false);
  assert.equal(
    isMissingOddsControlStorageError(new Error("connection timed out")),
    false,
  );
});

test("manual run input accepts only a supported sport and tier", () => {
  assert.equal(
    oddsRunRequestSchema.safeParse({ sport: "MLB", tier: "surface" }).success,
    true,
  );
  assert.equal(
    oddsRunRequestSchema.safeParse({ sport: "CRICKET", tier: "surface" })
      .success,
    false,
  );
  assert.equal(
    oddsRunRequestSchema.safeParse({ sport: "MLB", tier: "everything" })
      .success,
    false,
  );
});
