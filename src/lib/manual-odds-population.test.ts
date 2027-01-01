import assert from "node:assert/strict";
import test from "node:test";

import type { OddsEvent } from "@/lib/odds-board";
import { expandedBoardMarkets } from "@/lib/odds-verify";
import { ODDS_CONTROL_SPORTS } from "@/lib/odds-control";
import {
  buyDayStartAt,
  DEFAULT_EVENT_BUYS_PER_DAY,
  HARD_MAX_EVENT_BUYS_PER_DAY,
} from "@/lib/odds-event-buy-budget";
import {
  marketsToBuyNow,
  shouldSpendExpandedBuy,
  nextExpandedWindowOpensAt,
  withinExpandedBuyWindow,
  DEFAULT_EXPANDED_SPORT_ORDER,
  CATALOG_WORTH_READING_MARKETS,
  DEFAULT_EXPANDED_MAX_AGE_MINUTES,
  EVENT_MARKET_CATALOG_CREDIT_COST,
  canSkipExpandedEvent,
  eventMarketCatalogKeys,
  expandedCatchUpRunAt,
  EXPANDED_CATCHUP_MINUTES,
  EXPANDED_CATCHUP_MIN_GAP_MINUTES,
  expandedEventCreditCost,
  expandsFullSlate,
  intersectExpandedMarkets,
  isEarlyExpandedEvent,
  laterExpandedCreditReserve,
  mergeLastGoodBoardEvents,
  parseExpandedMaxAgeMinutes,
  parseExpandedSlateDays,
  parseExpandedSportOrder,
  selectExpandedSlateEvents,
  shouldBypassExpandedBuyCap,
  shouldHoldCreditsForLater,
  shouldRefreshSurfaceForExpanded,
  staleSurfaceSports,
  surfaceRefreshReachedProvider,
  unpricedCompetitionKey,
  expandedPassLookedAtSlate,
  resolveExpandedEventLimit,
} from "@/lib/manual-odds-population";

const NOW = new Date("2026-08-18T06:00:00.000Z");

function event(id: string, commenceTime: string): OddsEvent {
  return {
    id,
    sport: "MLB",
    commenceTime,
    home: `${id} home`,
    away: `${id} away`,
    selections: [
      {
        label: `${id} home`,
        market: "Moneyline",
        selection: `${id} home`,
        side: `${id} home`,
        featured: true,
        oddsAmerican: -110,
        book: "draftkings",
      },
    ],
  };
}

test("expanded warming can target tomorrow without spending on later games", () => {
  const rows = [
    event("today", "2026-08-18T23:00:00.000Z"),
    event("tomorrow", "2026-08-19T23:00:00.000Z"),
    event("later", "2026-08-20T23:00:00.000Z"),
  ];
  assert.deepEqual(
    selectExpandedSlateEvents(rows, ["tomorrow"], NOW).map((row) => row.id),
    ["tomorrow"],
  );
});

test("expanded day input accepts only the supported ET windows", () => {
  assert.deepEqual(
    parseExpandedSlateDays(" tomorrow, today, tomorrow,weekend "),
    ["tomorrow", "today"],
  );
});

test("a partial refresh retains future last-good fixtures", () => {
  const fresh = [event("fresh", "2026-08-19T23:00:00.000Z")];
  const prior = [
    event("fresh", "2026-08-19T22:00:00.000Z"),
    event("retained", "2026-08-19T21:00:00.000Z"),
    event("started", "2026-08-18T05:00:00.000Z"),
  ];
  const merged = mergeLastGoodBoardEvents(fresh, prior, NOW);
  assert.deepEqual(
    merged.map((row) => row.id),
    ["retained", "fresh"],
  );
  assert.equal(
    merged.find((row) => row.id === "fresh")?.commenceTime,
    fresh[0]?.commenceTime,
  );
});

test("a rescheduled game under a new provider id replaces its last-good row", () => {
  // Production, Oct 1: the provider moved Phillies @ Braves from 2:00 PM to
  // 8:11 PM ET and reissued the event id. Keyed on id alone, the 2:00 PM row
  // was retained as an "omitted" fixture and the board listed the game twice.
  const now = new Date("2026-10-01T13:00:00.000Z");
  const matchup = (id: string, commenceTime: string): OddsEvent => ({
    ...event(id, commenceTime),
    home: "Atlanta Braves",
    away: "Philadelphia Phillies",
  });
  const fresh = [
    matchup("5524c44b05e28aa899909c9e001184ec", "2026-10-02T00:11:00Z"),
  ];
  const prior = [
    matchup("2b7c78b3c1a232ece3e9752493924b6c", "2026-10-01T18:00:00Z"),
    // Same teams on a later slate day is a different game, and stays.
    matchup("next-day", "2026-10-02T22:00:00Z"),
    event("omitted", "2026-10-01T23:00:00Z"),
  ];
  assert.deepEqual(
    mergeLastGoodBoardEvents(fresh, prior, now).map((row) => row.id),
    ["omitted", "5524c44b05e28aa899909c9e001184ec", "next-day"],
  );
});

/** A college football row priced by `books` at `capturedAt`. */
function bowl(
  away: string,
  home: string,
  commenceTime: string,
  books: string[],
  capturedAt: string,
  sport = "NCAAF",
): OddsEvent {
  const id = `${away} @ ${home}`;
  const base = event(id, commenceTime);
  return {
    ...base,
    sport,
    away,
    home,
    selections: base.selections.map((row) => ({
      ...row,
      bookPrices: Object.fromEntries(books.map((book) => [book, -110])),
      bookCapturedAt: Object.fromEntries(
        books.map((book) => [book, capturedAt]),
      ),
    })),
  };
}
const FIVE = ["draftkings", "fanduel", "betmgm", "williamhill_us", "fanatics"];
const TWO = ["draftkings", "fanduel"];
const ids = (events: OddsEvent[]) => events.map((row) => row.id);

test("a playoff matchup that never happened leaves the board", () => {
  // Production, Jan 1: books priced Indiana @ Georgia and Boise State @ Wake
  // Forest before the field was set, then dropped both on Dec 19. The board
  // still offered them on game day.
  const now = new Date("2027-01-01T20:55:00Z");
  const live = "2027-01-01T20:54:00Z";
  const fresh = [
    bowl("BYU", "Georgia", "2027-01-01T21:10:00Z", FIVE, live),
    bowl("Texas", "Wake Forest", "2027-01-02T21:00:00Z", FIVE, live),
  ];
  const prior = [
    bowl("Indiana", "Georgia", "2027-01-01T21:00:00Z", TWO, live),
    bowl("Boise State", "Wake Forest", "2027-01-02T01:00:00Z", TWO, live),
    bowl("Iowa State", "LSU", "2027-01-03T00:50:00Z", FIVE, live),
  ];
  assert.deepEqual(ids(mergeLastGoodBoardEvents(fresh, prior, now)), [
    "BYU @ Georgia",
    "Texas @ Wake Forest",
    "Iowa State @ LSU",
  ]);
});

test("a game no book has repriced for two days is not kept", () => {
  const now = new Date("2027-01-01T20:55:00Z");
  const row = (capturedAt: string) =>
    bowl("Iowa State", "LSU", "2027-01-03T00:50:00Z", TWO, capturedAt);
  const kept = (capturedAt: string) =>
    mergeLastGoodBoardEvents([], [row(capturedAt)], now).length;
  assert.equal(kept("2026-12-31T12:00:00Z"), 1);
  assert.equal(kept("2026-12-19T00:55:00Z"), 0);
});

test("undecided next-round pairings wait, and the real game wins once set", () => {
  const now = new Date("2027-01-01T20:55:00Z");
  const live = "2027-01-01T20:54:00Z";
  const semi = (away: string, home: string, books: string[]) =>
    bowl(away, home, "2027-01-15T00:30:00Z", books, live);
  assert.deepEqual(
    mergeLastGoodBoardEvents(
      [
        semi("BYU", "Texas", TWO),
        semi("BYU", "Wake Forest", TWO),
        semi("Texas", "Georgia", TWO),
        semi("Wake Forest", "Georgia", TWO),
      ],
      [],
      now,
    ),
    [],
  );
  assert.deepEqual(
    ids(
      mergeLastGoodBoardEvents(
        [semi("BYU", "Texas", FIVE), semi("BYU", "Wake Forest", TWO)],
        [],
        now,
      ),
    ),
    ["BYU @ Texas"],
  );
});

test("doubleheaders, back-to-backs and weekly football are left alone", () => {
  const now = new Date("2026-09-10T12:00:00Z");
  const live = "2026-09-10T11:00:00Z";
  const first = bowl(
    "Mets",
    "Braves",
    "2026-09-11T17:00:00Z",
    TWO,
    live,
    "MLB",
  );
  const second = {
    ...bowl("Mets", "Braves", "2026-09-11T23:00:00Z", FIVE, live, "MLB"),
    id: "game 2",
  };
  const slate = [
    first,
    second,
    bowl("Mets", "Phillies", "2026-09-12T23:00:00Z", FIVE, live, "MLB"),
    bowl("Jets", "Bills", "2026-09-13T17:00:00Z", FIVE, live, "NFL"),
    bowl("Dolphins", "Jets", "2026-09-18T00:15:00Z", TWO, live, "NFL"),
  ];
  assert.equal(mergeLastGoodBoardEvents(slate, [], now).length, slate.length);
});

test("expanded order includes NCAAF and ignores sports without event markets", () => {
  // This list is the gate as well as the order: a sport missing from it never
  // has an expanded board bought, whatever its config says. NFL was absent for
  // a day after its props shipped, so every scheduled run finished with an
  // empty `expanded` block and spent nothing. It now sorts second — behind
  // MLB, which is the expensive card, and ahead of soccer, whose single
  // expanded market can be dropped without leaving a fixture unbettable.
  assert.deepEqual(
    parseExpandedSportOrder(null, ["NFL", "WNBA", "MLB", "SOCCER"]),
    ["MLB", "NFL", "WNBA", "SOCCER"],
  );
  // NCAAF now has its two alternate game-line markets; a sport with no
  // expanded markets at all is still dropped.
  assert.deepEqual(parseExpandedSportOrder(null, ["NCAAF", "MMA"]), ["NCAAF"]);
  assert.deepEqual(parseExpandedSportOrder("WNBA,MLB", ["MLB", "WNBA"]), [
    "WNBA",
    "MLB",
  ]);
  assert.deepEqual(parseExpandedSportOrder("MLB", ["MLB", "WNBA"]), [
    "MLB",
    "WNBA",
  ]);
  assert.deepEqual(parseExpandedSportOrder(null, ["TENNIS"]), ["TENNIS"]);
  assert.deepEqual(parseExpandedSportOrder("TENNIS,MLB", ["MLB", "TENNIS"]), [
    "TENNIS",
    "MLB",
  ]);
});

test("a short key holds MLB credits so today's WNBA expanded board still fits", () => {
  const wnbaCost = expandedEventCreditCost("WNBA");
  const mlbCost = expandedEventCreditCost("MLB");
  assert.ok(mlbCost > 0);
  assert.ok(wnbaCost > 0);
  const later = laterExpandedCreditReserve([{ sport: "WNBA", events: 2 }]);
  assert.equal(later, wnbaCost * 2);
  assert.equal(shouldHoldCreditsForLater(100, mlbCost, later, 25), true);
  assert.equal(shouldHoldCreditsForLater(400, mlbCost, later, 25), false);
  assert.equal(shouldHoldCreditsForLater(null, mlbCost, later, 25), false);
  assert.equal(shouldHoldCreditsForLater(40, mlbCost, 0, 25), false);
});

test("event market catalog reads every key any covered book prices", () => {
  const payload = {
    bookmakers: [
      { key: "draftkings", markets: [{ key: "h2h" }, { key: "team_totals" }] },
      {
        key: "fanduel",
        markets: [{ key: "team_totals" }, { key: "batter_walks" }],
      },
      { key: "broken", markets: "not-an-array" },
    ],
  };
  assert.deepEqual(eventMarketCatalogKeys(payload).sort(), [
    "batter_walks",
    "h2h",
    "team_totals",
  ]);
  assert.deepEqual(eventMarketCatalogKeys(null), []);
  assert.deepEqual(eventMarketCatalogKeys({ bookmakers: [] }), []);
});

test("expanded markets drop keys no book is pricing, keeping request order", () => {
  const desired = ["alternate_spreads", "batter_walks", "pitcher_walks"];
  assert.deepEqual(
    intersectExpandedMarkets(desired, [
      "pitcher_walks",
      "h2h",
      "alternate_spreads",
    ]),
    ["alternate_spreads", "pitcher_walks"],
  );
  // A failed catalog lookup must not empty the board — it falls back to asking
  // for everything, which is exactly the old behaviour.
  assert.deepEqual(intersectExpandedMarkets(desired, []), desired);
});

test("the reserve prices an expanded event with its catalog call included", () => {
  // Estimating high is the safe direction: the catalog can only make the real
  // spend smaller, so a reserve built on it never starves the next sport.
  assert.equal(EVENT_MARKET_CATALOG_CREDIT_COST, 1);
  assert.equal(expandedEventCreditCost("MLB") > 40, true);
  // Football's expanded event is halves plus player props (and, when owners
  // switch them on, the full-game ladder). Well past CATALOG_WORTH_READING_MARKETS,
  // so the catalog is read first and only the keys a book actually prices are billed.
  const nflCost = expandedEventCreditCost("NFL");
  assert.ok(
    nflCost > CATALOG_WORTH_READING_MARKETS,
    `NFL asks for ${nflCost} keys, which should be worth a catalog read`,
  );
  // Still an order of magnitude under MLB's even with the opt-in game ladder
  // on the catalog: that was the point of leaving those keys off by default.
  assert.ok(nflCost < expandedEventCreditCost("MLB"));
  // Double Chance, BTTS, Draw No Bet, 1st Half Result and the 1st Half total
  // ladder.
  assert.equal(expandedEventCreditCost("SOCCER"), 6);
});

test("the catalog is read for the sports whose request list can waste credits", () => {
  // MLB asks for 58 markets and WNBA 36: most of a prop card goes unpriced on
  // any given fixture, so one credit spent learning which keys are live saves
  // many. Tennis asks for four and soccer for six, where the catalog can cost
  // more than the markets it would skip.
  assert.ok(expandedBoardMarkets("MLB").length > CATALOG_WORTH_READING_MARKETS);
  assert.ok(
    expandedBoardMarkets("WNBA").length > CATALOG_WORTH_READING_MARKETS,
  );
  assert.ok(
    expandedBoardMarkets("TENNIS").length <= CATALOG_WORTH_READING_MARKETS,
  );
  assert.ok(
    expandedBoardMarkets("SOCCER").length <= CATALOG_WORTH_READING_MARKETS,
  );
});

test("a catalog outage keeps the full request list rather than emptying the board", () => {
  // [] means the lookup failed, not that the fixture prices nothing. Reading it
  // as "nothing is priced" would skip the odds call and blank a live board.
  const wanted = expandedBoardMarkets("MLB");
  assert.deepEqual(intersectExpandedMarkets(wanted, []), wanted);
});

test("a surface refresh that reached no provider is not a successful populate", () => {
  // The shape of the run that hid a spent key for a day: every sport served
  // last-good data, every board still held events, and the job went green.
  const allStale = {
    MLB: { source: "stale_provider_failure", stale: true },
    WNBA: { source: "stale_provider_failure", stale: true },
    TENNIS: { source: "stale_provider_failure", stale: true },
  };
  assert.equal(surfaceRefreshReachedProvider(true, allStale), false);

  // One live board is enough: the others may be out of season.
  assert.equal(
    surfaceRefreshReachedProvider(true, {
      ...allStale,
      MLB: { source: "provider", stale: false },
    }),
    true,
  );
});

test("a top-up that asked for no surface refresh is not judged on one", () => {
  // `surface=0` reads the cache by design, so `runtime_cache` everywhere is the
  // correct outcome, not a provider failure.
  assert.equal(
    surfaceRefreshReachedProvider(false, {
      MLB: { source: "runtime_cache", stale: false },
    }),
    true,
  );
});

test("stale sports are named so a frozen board says which one froze", () => {
  assert.deepEqual(
    staleSurfaceSports({
      WNBA: { source: "stale_cache_only", stale: true },
      MLB: { source: "provider", stale: false },
      TENNIS: { source: "stale_cache_only", stale: true },
    }),
    ["TENNIS", "WNBA"],
  );
});

test("NCAAF games are not one unpriced competition", () => {
  // Two empty FCS kickoffs must not skip Alabama later the same day.
  assert.equal(
    unpricedCompetitionKey({ id: "fcs-noon", sport: "NCAAF" }),
    "NCAAF:fcs-noon",
  );
  assert.equal(
    unpricedCompetitionKey({ id: "bama-night", sport: "NCAAF" }),
    "NCAAF:bama-night",
  );
  assert.equal(
    unpricedCompetitionKey({
      id: "efl-1",
      sport: "SOCCER",
      league: "EFL_CUP",
    }),
    "SOCCER:EFL_CUP",
  );
});

test("college expanded runs cover their full slates, not twenty games", () => {
  assert.equal(resolveExpandedEventLimit("NCAAF", 20), 200);
  assert.equal(resolveExpandedEventLimit("NCAAF", 1), 200);
  assert.equal(resolveExpandedEventLimit("NCAAB", 20), 200);
  assert.equal(resolveExpandedEventLimit("NCAAB", 1), 200);
  assert.equal(resolveExpandedEventLimit("MLB", 20), 20);
  assert.equal(resolveExpandedEventLimit("NFL", 20), 20);
  assert.equal(resolveExpandedEventLimit("NCAAF", 0), 0);
  assert.equal(resolveExpandedEventLimit("NCAAB", 0), 0);
  assert.equal(expandedEventCreditCost("NCAAF"), 4);
  // Two ladders, two team-total keys and the five first-half keys. The estimate counts every
  // registered key, the owner-toggled ones included, the same way it does for
  // NFL — a planning number that may overshoot what a default run spends, but
  // never undershoots it.
  assert.equal(expandedEventCreditCost("NCAAB"), 9);
});

test("an expanded NCAAF pass refreshes the cached surface board", () => {
  const cached = [{ commenceTime: "2026-09-19T16:00:00Z" }];
  const morning = Date.parse("2026-09-19T12:00:00.000Z");
  assert.equal(
    shouldRefreshSurfaceForExpanded("NCAAF", cached, false, morning),
    true,
  );
  assert.equal(
    shouldRefreshSurfaceForExpanded("NCAAF", cached, true, morning),
    false,
  );
  assert.equal(
    shouldRefreshSurfaceForExpanded("MLB", cached, false, morning),
    false,
  );
  assert.equal(
    shouldRefreshSurfaceForExpanded("MLB", [], false, morning),
    true,
  );
});

test("a targeted expanded run is not success against an empty slate", () => {
  assert.equal(expandedPassLookedAtSlate(0, {}), true);
  assert.equal(expandedPassLookedAtSlate(20, { NCAAF: { events: 0 } }), false);
  assert.equal(expandedPassLookedAtSlate(20, { NCAAF: { events: 14 } }), true);
  assert.equal(
    expandedPassLookedAtSlate(20, {
      MLB: { events: 8 },
      NCAAF: { events: 0 },
    }),
    true,
  );
});

test("a complete expanded board is refetched once its prices have aged", () => {
  const now = Date.parse("2026-08-26T13:22:00.000Z");
  const lastEvening = Date.parse("2026-08-25T18:20:00.000Z");
  // The shape of the 13:22 populate: covered, and serving prices from the
  // previous evening. Coverage alone said skip, which is how a board that was
  // filled once stopped moving for the rest of the day.
  assert.equal(canSkipExpandedEvent(true, lastEvening, 120, now), false);

  // Written by the run three hours earlier — also due.
  assert.equal(
    canSkipExpandedEvent(true, now - 3 * 60 * 60_000, 120, now),
    false,
  );

  // Written minutes ago: a manual run right after a scheduled one must not
  // re-bill the whole card.
  assert.equal(canSkipExpandedEvent(true, now - 5 * 60_000, 120, now), true);
});

test("an incomplete or uncached expanded board is never skipped", () => {
  const now = Date.now();
  assert.equal(canSkipExpandedEvent(false, now, 120, now), false);
  assert.equal(canSkipExpandedEvent(true, null, 120, now), false);
});

test("an incomplete NCAAF board may spend past today's buy cap", () => {
  assert.equal(
    shouldBypassExpandedBuyCap({
      sport: "NCAAF",
      fullyCovered: false,
      buysToday: 1,
    }),
    true,
  );
  assert.equal(
    shouldBypassExpandedBuyCap({
      sport: "NCAAF",
      fullyCovered: false,
      buysToday: HARD_MAX_EVENT_BUYS_PER_DAY,
    }),
    false,
  );
  assert.equal(
    shouldBypassExpandedBuyCap({ sport: "NCAAF", fullyCovered: true }),
    false,
  );
  assert.equal(
    shouldBypassExpandedBuyCap({ sport: "MLB", fullyCovered: false }),
    false,
  );
});

test("the expanded max age falls back rather than trusting a bad query value", () => {
  assert.equal(
    parseExpandedMaxAgeMinutes(null),
    DEFAULT_EXPANDED_MAX_AGE_MINUTES,
  );
  assert.equal(
    parseExpandedMaxAgeMinutes("nonsense"),
    DEFAULT_EXPANDED_MAX_AGE_MINUTES,
  );
  assert.equal(
    parseExpandedMaxAgeMinutes("-5"),
    DEFAULT_EXPANDED_MAX_AGE_MINUTES,
  );
  assert.equal(parseExpandedMaxAgeMinutes("45"), 45);
  // 0 forces every covered board to refetch — the escape hatch for a slate that
  // has to be rebuilt now.
  assert.equal(parseExpandedMaxAgeMinutes("0"), 0);
  assert.equal(parseExpandedMaxAgeMinutes("99999"), 24 * 60);
});

test("soccer expands every fixture on the board, not just today's slate", () => {
  // Double Chance is a single 1-credit market, and the soccer board carries
  // roughly six days of fixtures. Capping expansion to the ET slate day saved
  // almost nothing and cost the market entirely — 46 of 49 fixtures had no
  // Double Chance, so it appeared on a handful of games and vanished on the
  // rest.
  const now = new Date("2026-08-26T17:00:00Z");
  const events = [
    { id: "today", commenceTime: "2026-08-26T23:00:00Z" },
    { id: "tomorrow", commenceTime: "2026-08-27T23:00:00Z" },
    { id: "day-four", commenceTime: "2026-08-29T23:00:00Z" },
    { id: "started", commenceTime: "2026-08-26T12:00:00Z" },
  ] as unknown as OddsEvent[];

  const soccer = selectExpandedSlateEvents(events, ["today"], now, "SOCCER");
  assert.deepEqual(
    soccer.map((e) => e.id),
    ["today", "tomorrow", "day-four"],
  );
  // A fixture already under way is still excluded — full slate, not full history.
  assert.ok(!soccer.some((e) => e.id === "started"));

  // MLB keeps the slate-day budget control: its expanded board is ~20 credits a
  // game, so paying that for a fixture four days out is exactly what the filter
  // exists to prevent.
  assert.deepEqual(
    selectExpandedSlateEvents(events, ["today"], now, "MLB").map((e) => e.id),
    ["today"],
  );
  // Unchanged when no sport is supplied.
  assert.deepEqual(
    selectExpandedSlateEvents(events, ["today"], now).map((e) => e.id),
    ["today"],
  );
});

test("expandsFullSlate is keyed on cost shape and is case-insensitive", () => {
  assert.equal(expandsFullSlate("SOCCER"), true);
  assert.equal(expandsFullSlate("soccer"), true);
  assert.equal(expandsFullSlate(" Soccer "), true);
  assert.equal(expandsFullSlate("MLB"), false);
  assert.equal(expandsFullSlate("TENNIS"), false);
});

test("the deep board is only looked at once the book has plausibly opened it", () => {
  const now = Date.parse("2026-09-09T12:00:00Z");
  const inHours = (h: number) => new Date(now + h * 3_600_000).toISOString();

  // Football's slate is known days out and priced early.
  assert.equal(withinExpandedBuyWindow(inHours(30), "NFL", now), true);
  assert.equal(withinExpandedBuyWindow(inHours(40), "NFL", now), false);
  // Baseball opens later, so the same 30 hours is too early to pay attention.
  assert.equal(withinExpandedBuyWindow(inHours(30), "MLB", now), false);
  assert.equal(withinExpandedBuyWindow(inHours(6), "MLB", now), true);
  // A game already under way is never worth a buy.
  assert.equal(withinExpandedBuyWindow(inHours(-1), "NFL", now), false);
});

test("basketball's window never opens before the game's own buy day", () => {
  // 2026-10-21 Mavericks at Rockets, 20:40 ET. Bought at 00:50 ET, which is
  // the previous buy day, so the 16:55 ET run bought the whole card again.
  const tip = "2026-10-22T00:40:00Z";
  const overnight = Date.parse("2026-10-21T04:50:00Z");
  const beforeDawn = Date.parse("2026-10-21T08:55:00Z");
  const buyDayOpens = Date.parse("2026-10-21T12:00:00Z"); // 08:00 EDT
  assert.equal(buyDayStartAt(Date.parse(tip)), buyDayOpens);

  assert.equal(withinExpandedBuyWindow(tip, "NBA", overnight), false);
  assert.equal(withinExpandedBuyWindow(tip, "NBA", beforeDawn), false);
  assert.equal(withinExpandedBuyWindow(tip, "NBA", buyDayOpens - 1), false);
  assert.equal(withinExpandedBuyWindow(tip, "NBA", buyDayOpens), true);
  assert.equal(withinExpandedBuyWindow(tip, "WNBA", beforeDawn), false);
  // Baseball keeps its twenty-hour window.
  assert.equal(withinExpandedBuyWindow(tip, "MLB", beforeDawn), true);
});

test("the basketball buy day opens at 08:00 ET in standard time too", () => {
  // 2026-12-01 is EST, so 08:00 ET is 13:00Z.
  const tip = "2026-12-02T00:30:00Z";
  assert.equal(
    buyDayStartAt(Date.parse(tip)),
    Date.parse("2026-12-01T13:00:00Z"),
  );
  assert.equal(
    withinExpandedBuyWindow(tip, "NBA", Date.parse("2026-12-01T12:30:00Z")),
    false,
  );
  assert.equal(
    withinExpandedBuyWindow(tip, "NBA", Date.parse("2026-12-01T13:00:00Z")),
    true,
  );
});

test("a basketball pass ahead of the buy window comes back when it opens", () => {
  // 2026-12-23: the pass ran at 07:40 ET and the next was due at 19:40 ET.
  const now = new Date("2026-12-23T12:40:49.000Z");
  const board = [
    { commenceTime: "2026-12-24T00:10:00Z" },
    { commenceTime: "2026-12-24T03:40:00Z" },
    { commenceTime: "2026-12-25T17:00:00Z" },
  ];
  const opensAt = nextExpandedWindowOpensAt(board, "NBA", now.getTime());
  assert.equal(opensAt, Date.parse("2026-12-23T13:00:00Z")); // 08:00 EST
  const at = expandedCatchUpRunAt({
    uncovered: 1,
    scheduledAt: new Date("2026-12-24T00:40:47.000Z"),
    lastRunAt: new Date("2026-12-23T12:40:47.000Z"),
    notBefore: new Date(opensAt!),
    now,
  });
  assert.equal(at?.toISOString(), "2026-12-23T13:10:47.000Z"); // 08:10 ET
  for (const { commenceTime } of board.slice(0, 2)) {
    assert.equal(
      withinExpandedBuyWindow(commenceTime, "NBA", at!.getTime()),
      true,
    );
  }
});

test("the window wake-up targets the next unopened day, basketball only", () => {
  const board = [
    { commenceTime: "2026-10-22T00:40:00Z" },
    { commenceTime: "2026-10-22T23:30:00Z" },
  ];
  // 08:30 EDT: tonight's window is open, so only tomorrow's is waiting.
  const now = Date.parse("2026-10-21T12:30:00Z");
  assert.equal(
    nextExpandedWindowOpensAt(board, "WNBA", now),
    Date.parse("2026-10-22T12:00:00Z"),
  );
  assert.equal(nextExpandedWindowOpensAt(board.slice(0, 1), "NBA", now), null);
  assert.equal(nextExpandedWindowOpensAt([], "NBA", now), null);
  assert.equal(nextExpandedWindowOpensAt(board, "NHL", now), null);
});

test("the one buy waits for the card to open, but never past last call", () => {
  const now = Date.parse("2026-09-09T12:00:00Z");
  const inHours = (h: number) => new Date(now + h * 3_600_000).toISOString();
  const featured = [
    "h2h_h1",
    "totals_h1",
    "player_pass_yds",
    "player_rush_yds",
    "player_receptions",
    "player_reception_yds",
  ];
  const ladders = featured.map((key) =>
    key.startsWith("h2h") || key.startsWith("totals")
      ? `alternate_${key}`
      : `${key}_alternate`,
  );
  const wanted = [...featured, ...ladders];

  // Two featured of six, eight hours out: hold. The catalog read cost a credit
  // and spent no allowance, so the next pass can still buy.
  assert.equal(
    shouldSpendExpandedBuy({
      priced: featured.slice(0, 2),
      wanted,
      commenceTime: inHours(8),
      now,
    }),
    false,
  );
  // The whole featured card open and NOT ONE alternate ladder posted. Judged
  // against everything requested this is half, and the buy would wait for last
  // call while every headline market sat there available — the board empty all
  // day for markets open by breakfast. Judged on the featured card it is full
  // coverage, and it buys.
  assert.equal(
    shouldSpendExpandedBuy({
      priced: featured,
      wanted,
      commenceTime: inHours(8),
      now,
    }),
    true,
  );
  // Two hours out, still thin: cappers need something to log more than they
  // need every alternate ladder.
  assert.equal(
    shouldSpendExpandedBuy({
      priced: featured.slice(0, 1),
      wanted,
      commenceTime: inHours(2),
      now,
    }),
    true,
  );
  // Nothing priced is never worth the odds call, at any hour.
  assert.equal(
    shouldSpendExpandedBuy({
      priced: [],
      wanted,
      commenceTime: inHours(1),
      now,
    }),
    false,
  );
});

test("every sport with an expanded card is in the pass that buys it", () => {
  // The invariant this whole file exists to protect. DEFAULT_EXPANDED_SPORT_ORDER
  // is the gate: a sport missing from it never has its expanded board bought,
  // however complete its markets and config are. NFL shipped props, was enabled,
  // had all 28 keys configured and a schedule that fired every six hours — and
  // bought nothing for a day, because it was absent from this one list and no
  // test compared the two.
  for (const sport of ODDS_CONTROL_SPORTS) {
    if (expandedBoardMarkets(sport).length === 0) continue;
    assert.ok(
      (DEFAULT_EXPANDED_SPORT_ORDER as readonly string[]).includes(sport),
      `${sport} has an expanded card but is missing from DEFAULT_EXPANDED_SPORT_ORDER, so nothing will ever buy it`,
    );
  }
});

test("an event is bought once a day by default", () => {
  // The owner decision: one deep board per event per buy day. It holds only
  // because a pass that finds nothing priced spends no allowance.
  assert.equal(DEFAULT_EVENT_BUYS_PER_DAY, 1);
  assert.ok(DEFAULT_EVENT_BUYS_PER_DAY <= HARD_MAX_EVENT_BUYS_PER_DAY);
});

// The 2026-09-11 MLB slate. The expanded pass at 06:45 UTC was handed the 12
// fixtures the 06:15 surface run had found and bought all 12 — a clean run by
// every number it reports. The 12:15 surface run found 15. Three games
// (Pirates at Cubs, Dodgers at Marlins, Rangers at Diamondbacks) had no
// alternates and no props all day, because the next expanded pass was not due
// until 18:45 and the Cubs first pitch was 18:21.
test("fixtures with no board at all bring the expanded pass forward", () => {
  const now = new Date("2026-09-11T12:15:00.000Z");
  const at = expandedCatchUpRunAt({
    uncovered: 3,
    scheduledAt: new Date("2026-09-11T18:45:00.000Z"),
    lastRunAt: new Date("2026-09-11T06:45:00.000Z"),
    now,
  });
  assert.ok(at, "three uncovered fixtures must not wait for the full cadence");
  assert.equal(at.getTime(), now.getTime() + EXPANDED_CATCHUP_MINUTES * 60_000);
  // Early enough that the 18:21 matinee is still bettable.
  assert.ok(at.getTime() < Date.parse("2026-09-11T18:21:00.000Z"));
});

test("a fully covered slate leaves the schedule alone", () => {
  assert.equal(
    expandedCatchUpRunAt({
      uncovered: 0,
      scheduledAt: new Date("2026-09-11T18:45:00.000Z"),
      lastRunAt: new Date("2026-09-11T06:45:00.000Z"),
      now: new Date("2026-09-11T12:15:00.000Z"),
    }),
    null,
  );
});

test("a pass that just ran does not immediately queue another", () => {
  const now = new Date("2026-09-11T12:15:00.000Z");
  // The run finished a minute ago and still left a fixture uncovered, because
  // no book has opened its deep card. Looking again costs a catalog credit, so
  // the retry is cheap — but it waits out the floor rather than spinning.
  const at = expandedCatchUpRunAt({
    uncovered: 1,
    scheduledAt: new Date("2026-09-12T00:15:00.000Z"),
    lastRunAt: new Date("2026-09-11T12:14:00.000Z"),
    now,
  });
  assert.ok(at);
  assert.equal(
    at.getTime(),
    Date.parse("2026-09-11T12:14:00.000Z") +
      EXPANDED_CATCHUP_MIN_GAP_MINUTES * 60_000,
  );
});

test("a catch-up never defers a run that is already due sooner", () => {
  const now = new Date("2026-09-11T12:15:00.000Z");
  // Due in five minutes. Rescheduling to now+15 would push the board further
  // away than leaving it alone, which is the one thing this must never do.
  assert.equal(
    expandedCatchUpRunAt({
      uncovered: 3,
      scheduledAt: new Date("2026-09-11T12:20:00.000Z"),
      lastRunAt: new Date("2026-09-11T06:45:00.000Z"),
      now,
    }),
    null,
  );
  // Overdue is likewise left alone.
  assert.equal(
    expandedCatchUpRunAt({
      uncovered: 3,
      scheduledAt: new Date("2026-09-11T11:00:00.000Z"),
      lastRunAt: new Date("2026-09-11T06:45:00.000Z"),
      now,
    }),
    null,
  );
});

test("a sport that has never run expanded still gets a catch-up", () => {
  const now = new Date("2026-09-11T12:15:00.000Z");
  const at = expandedCatchUpRunAt({
    uncovered: 2,
    scheduledAt: null,
    lastRunAt: null,
    now,
  });
  assert.ok(at);
  assert.equal(at.getTime(), now.getTime() + EXPANDED_CATCHUP_MINUTES * 60_000);
});

test("a ladder retry waits until the soonest game is due again", () => {
  const now = new Date("2026-09-15T13:00:00.000Z");
  const scheduledAt = new Date("2026-09-16T01:20:00.000Z");
  const lastRunAt = new Date("2026-09-15T07:10:00.000Z");
  const at = expandedCatchUpRunAt({
    uncovered: 7,
    scheduledAt,
    lastRunAt,
    notBefore: new Date("2026-09-15T13:40:00.000Z"),
    now,
  });
  assert.equal(at?.toISOString(), "2026-09-15T13:40:00.000Z");

  // A retry that is already due never pulls the pass inside the usual lead.
  const due = expandedCatchUpRunAt({
    uncovered: 7,
    scheduledAt,
    lastRunAt,
    notBefore: new Date("2026-09-15T12:00:00.000Z"),
    now,
  });
  assert.equal(
    due?.getTime(),
    now.getTime() + EXPANDED_CATCHUP_MINUTES * 60_000,
  );
});

test("NFL sees the whole week, not just today and tomorrow", () => {
  // Thursday 2026-09-17, midday ET. Under the old slate-day filter the only
  // NFL game an expanded pass could see was Thursday night's; Sunday's slate
  // stayed invisible until Saturday afternoon.
  const now = new Date("2026-09-17T16:00:00Z");
  const events = [
    { id: "sun-late", commenceTime: "2026-09-20T20:25:00Z" },
    { id: "thu-night", commenceTime: "2026-09-18T00:15:00Z" },
    { id: "sun-early", commenceTime: "2026-09-20T17:00:00Z" },
    { id: "mon-night", commenceTime: "2026-09-22T00:15:00Z" },
    { id: "next-sunday", commenceTime: "2026-09-27T17:00:00Z" },
    { id: "kicked-off", commenceTime: "2026-09-17T15:00:00Z" },
  ] as unknown as OddsEvent[];

  assert.deepEqual(
    selectExpandedSlateEvents(events, ["today", "tomorrow"], now, "NFL").map(
      (e) => e.id,
    ),
    // In-window first, so a per-run cap cannot starve tonight's game; then the
    // rest of the week by kickoff. Beyond seven days and already-started games
    // stay out.
    ["thu-night", "sun-early", "sun-late", "mon-night"],
  );

  assert.equal(
    isEarlyExpandedEvent("2026-09-18T00:15:00Z", "NFL", +now),
    false,
  );
  assert.equal(isEarlyExpandedEvent("2026-09-20T17:00:00Z", "NFL", +now), true);
  assert.equal(
    isEarlyExpandedEvent("2026-09-27T17:00:00Z", "NFL", +now),
    false,
  );
  // NCAAF is the same weekly sport: Saturday's card has to be buyable on
  // Thursday, or "Run expanded now" walks an empty slate and reports success.
  assert.equal(
    isEarlyExpandedEvent("2026-09-20T17:00:00Z", "NCAAF", +now),
    true,
  );
  assert.deepEqual(
    selectExpandedSlateEvents(events, ["today", "tomorrow"], now, "NCAAF").map(
      (e) => e.id,
    ),
    ["thu-night", "sun-early", "sun-late", "mon-night"],
  );
  // A sport without an early horizon still follows the slate-day filter.
  assert.equal(
    isEarlyExpandedEvent("2026-09-20T17:00:00Z", "MLB", +now),
    false,
  );
});

test("pulled props do not hold a game's alternate ladders", () => {
  const now = Date.parse("2026-10-07T23:00:00Z");
  const commenceTime = "2026-10-11T17:00:00Z";
  const wanted = [
    "h2h",
    "spreads",
    "totals",
    "player_pass_yds",
    "player_rush_yds",
    "player_reception_yds",
    "player_anytime_td",
    "alternate_spreads",
    "alternate_totals",
  ];
  const gameLines = ["h2h", "spreads", "totals", "alternate_spreads"];
  // Props off the board: the full buy holds, the game lines still buy.
  assert.deepEqual(
    marketsToBuyNow({ priced: gameLines, wanted, commenceTime, now }),
    gameLines,
  );
  // No alternate ladder priced: nothing worth a partial buy, keep waiting.
  assert.deepEqual(
    marketsToBuyNow({
      priced: ["h2h", "spreads", "totals"],
      wanted,
      commenceTime,
      now,
    }),
    [],
  );
  // Full card open: everything priced, as before.
  assert.deepEqual(
    marketsToBuyNow({ priced: wanted, wanted, commenceTime, now }),
    wanted,
  );
});

test("a partial NHL buy takes the priced props, not alt lines alone", () => {
  // 2026-11-11: four of eight NHL prop families priced at 09:40 ET.
  const now = Date.parse("2026-11-11T14:40:00Z");
  const commenceTime = "2026-11-12T00:10:00Z";
  const wanted = [
    "alternate_spreads",
    "alternate_totals",
    "player_shots_on_goal",
    "player_goals",
    "player_points",
    "player_assists",
    "player_total_saves",
    "player_blocked_shots",
    "player_power_play_points",
    "player_faceoffs_won",
  ];
  const priced = [
    "alternate_spreads",
    "alternate_totals",
    "player_shots_on_goal",
    "player_goals",
    "player_points",
    "player_assists",
  ];
  assert.deepEqual(
    marketsToBuyNow({ priced, wanted, commenceTime, now }),
    priced,
  );
});
