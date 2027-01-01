import "server-only";

import { afterResponse } from "@/lib/after-response";
import { bookmakersQueryParam, isBookKey } from "@/lib/books";
import { addEspnMmaWinningMethods } from "@/lib/espn-mma-odds";
import {
  CATALOG_WORTH_READING_MARKETS,
  eventMarketCatalogKeys,
  intersectExpandedMarkets,
} from "@/lib/manual-odds-population";
import {
  shouldCircuitBreak,
  shouldCircuitBreakTennisSurface,
} from "@/lib/odds-budget";
import { oddsApiKey } from "@/lib/odds-config";
import { fetchWithOddsKeyRollover } from "@/lib/odds-key-rollover";
import { providerFetchInit } from "@/lib/odds-provider-fetch";
import { surfaceCommenceQuery } from "@/lib/odds-surface-window";
import {
  SOCCER_LEAGUES,
  SOCCER_LEAGUE_LIMIT,
  selectLeaguesWithFixtures,
  selectSoccerLeagues,
  soccerLeagueByKey,
  type LeagueFixtureWindow,
  type OddsApiSportRow,
  type SoccerLeague,
} from "@/lib/soccer-leagues";
import {
  TENNIS_CANDIDATE_LIMIT,
  TENNIS_SURFACE_CREDIT_COST,
  TENNIS_TOUR_LIMIT,
  selectTennisTours,
  selectTennisToursWithFixtures,
  tennisTourByKey,
  type TennisFixtureWindow,
  type TennisTour,
} from "@/lib/tennis-tours";
import { prisma } from "@/lib/prisma";
import {
  claimVerificationRequest,
  completeVerificationRequest,
} from "@/lib/odds-verification-control";
import {
  dedupeOddsEvents,
  normalizeEventBoard,
  normalizeUpcomingEvent,
  sortByKickoff,
  SURFACE_BOARD_EVENT_LIMIT,
  type OddsBoardOpts,
  type OddsEvent,
  type OddsSelection,
} from "@/lib/odds-board";
import { marketsToBuyNow } from "@/lib/manual-odds-population";
import {
  VERIFY_REGIONS,
  VERIFY_TTL_SECONDS,
  collectAvailablePrices,
  defaultExpandedBoardMarkets,
  withFeaturedGameLineCompanions,
  getOddsForBook as getOddsForBookFromEvent,
  liveLineAmerican,
  verificationMarkets,
  verifyOdds,
  type RawEventOdds,
  type VerifyResult,
} from "@/lib/odds-verify";

export type { OddsEvent, OddsSelection, OddsBoardOpts as OddsFetchOpts };
export {
  getOddsForBook,
  normalizeEventBoard,
  preferredThenAll,
} from "@/lib/odds-board";
export { getOddsForBookFromEvent as getOddsForBookEvent };
export { oddsApiKey } from "@/lib/odds-config";

/**
 * The Odds API client (odds-assist + auto-grade). Reads ODDS_API_KEY (or the
 * historical ODD_API_KEY alias) at runtime. Individual calls still degrade
 * gracefully, while production readiness fails closed if the provider is not
 * configured and reachable.
 *
 * Monthly budget: 20,000 credits (board warm, verify, results cron, CLV).
 * See docs/qa/SCL_GPT_CLAUDE_DELIVERABLES.md Step 5 and src/lib/odds-budget.ts.
 *
 * SCL sport keys (NBA, MLB, …) differ from The Odds API's (basketball_nba, …), so all
 * translation lives here and is shared with the auto-grade results provider.
 *
 * Capper books (M4): when CapperProfile.books is non-empty, requests use `bookmakers=`;
 * empty books keeps today's `regions=us`. Never emit an empty board solely because of the
 * filter — fall back to regions=us. Verification always filters to the capper's books.
 */
const SCL_TO_ODDS_API: Record<string, string> = {
  NFL: "americanfootball_nfl",
  NBA: "basketball_nba",
  NCAAF: "americanfootball_ncaaf",
  NCAAB: "basketball_ncaab",
  MLB: "baseball_mlb",
  NHL: "icehockey_nhl",
  WNBA: "basketball_wnba",
  CFL: "americanfootball_cfl",
  // One key covers every promotion (UFC, PFL, Bellator), so there is no
  // per-event key to resolve the way soccer and tennis need. Fighters have no
  // `teams.ts` rows, which is fine — `resolveKnownTeam` returns null for
  // unknown names and soccer/tennis have run that way since launch.
  MMA: "mma_mixed_martial_arts",
};

/**
 * Extra Odds API keys that belong to the same SCL sport.
 *
 * The Odds API files preseason under its OWN sport key, so a board that asks
 * only for `americanfootball_nfl` shows nothing all August — the games exist,
 * they are simply filed elsewhere. These are fetched alongside the primary key
 * and merged into one slate.
 */
const ODDS_API_EXTRA_SPORTS: Record<string, string[]> = {
  NFL: ["americanfootball_nfl_preseason"],
  NBA: ["basketball_nba_preseason"],
};

/** League tag carried on an event so verification can find its own sport key. */
export function extraSportLeagueTag(oddsApiSport: string): string {
  return oddsApiSport.toUpperCase();
}

const EXTRA_SPORT_BY_TAG: Record<string, string> = Object.fromEntries(
  Object.values(ODDS_API_EXTRA_SPORTS)
    .flat()
    .map((key) => [extraSportLeagueTag(key), key]),
);

const ODDS_API_TO_SCL: Record<string, string> = Object.fromEntries(
  Object.entries(SCL_TO_ODDS_API).map(([scl, api]) => [api, scl]),
);

export function toOddsApiSport(sclKey: string): string | undefined {
  return SCL_TO_ODDS_API[sclKey];
}

/** Resolve Odds API sport key — soccer uses per-league keys. */
export function resolveOddsApiSport(
  sclSport: string,
  league?: string | null,
): string | undefined {
  if (sclSport === "SOCCER") {
    if (!league) return undefined;
    return soccerLeagueByKey(league)?.oddsApiKey;
  }
  // Tennis, like soccer, has no single sport key — one key per tournament, and
  // a tournament lasts about a week. The league tag carried on the event is the
  // only route back to its key once the tour has moved on, which is what lets a
  // pick logged at Cincinnati still verify in September.
  if (sclSport === "TENNIS") {
    if (!league) return undefined;
    return tennisTourByKey(league)?.oddsApiKey;
  }
  // A preseason pick must verify against the preseason key it came from, not
  // the regular-season one, or its event is simply absent.
  const extra = league ? EXTRA_SPORT_BY_TAG[league.toUpperCase()] : undefined;
  if (extra) return extra;
  return toOddsApiSport(sclSport);
}

export function toSclSport(oddsApiKey: string): string | undefined {
  return ODDS_API_TO_SCL[oddsApiKey];
}

/** Sports we can odds-assist / auto-grade as game moneyline + totals. */
export function oddsAssistSupported(sclKey: string): boolean {
  return (
    sclKey in SCL_TO_ODDS_API || sclKey === "SOCCER" || sclKey === "TENNIS"
  );
}

/** regions=us when books empty; else bookmakers=<keys>. */
function oddsScopeQuery(books?: readonly string[]): string {
  const bm = bookmakersQueryParam(books ?? []);
  if (bm) return `bookmakers=${encodeURIComponent(bm)}`;
  return `regions=${VERIFY_REGIONS}`;
}

export type OddsUsagePurpose = "board" | "verify" | "results" | "clv";

let lastOddsApiRemaining: number | null = null;
let lastOddsApiCapacity: number | null = null;
let lastOddsApiRunCost = 0;
let circuitBreakSuspended = false;

/**
 * A pinned one-shot key is meant to be spent on this populate. The 25-credit
 * reserve would otherwise stop soccer/NFL after two leagues and leave football
 * empty while credits are still sitting on the key.
 */
export function setOddsCircuitBreakSuspended(suspended: boolean): void {
  circuitBreakSuspended = suspended;
}

function shouldSkipUncachedBoard(
  remaining: number | null,
  capacity: number | null = null,
) {
  return !circuitBreakSuspended && shouldCircuitBreak(remaining, capacity);
}

function surfaceOddsPath(
  apiSport: string,
  key: string,
  books?: readonly string[],
  markets: readonly string[] = ["h2h", "spreads", "totals"],
): string {
  return (
    `https://api.the-odds-api.com/v4/sports/${apiSport}/odds/` +
    `?apiKey=${key}&${oddsScopeQuery(books)}&markets=${markets.join(",")}&oddsFormat=american&${surfaceCommenceQuery()}`
  );
}

/** Free `/events` probe — skip a paid odds call when the slate window is empty. */
async function hasUpcomingSurfaceEvents(
  apiSport: string,
  fresh?: boolean,
): Promise<boolean> {
  try {
    const { response: res } = await fetchWithOddsKeyRollover(
      (key) =>
        `https://api.the-odds-api.com/v4/sports/${apiSport}/events/` +
        `?apiKey=${key}&${surfaceCommenceQuery()}`,
      providerFetchInit(fresh, 3600),
    );
    if (!res?.ok) return true;
    const rows = (await res.json()) as unknown;
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return true;
  }
}

/** Last `x-requests-remaining` observed from an Odds API response. */
export function getLastOddsApiRemaining(): number | null {
  return lastOddsApiRemaining;
}

/**
 * Plan size of the key in use, as `remaining + used` from the last response.
 *
 * The Odds API never states the plan directly, but it returns both halves of it
 * on every response, so the cap is observable without configuring it. The
 * circuit-breaker reserve scales from this — see `circuitBreakThreshold`.
 */
export function getLastOddsApiCapacity(): number | null {
  return lastOddsApiCapacity;
}

/**
 * Drop cached remaining/capacity so a pinned one-shot key is not judged
 * against the previous (often exhausted) Vercel key on a warm isolate.
 */
export function resetLastOddsApiUsage(): void {
  lastOddsApiRemaining = null;
  lastOddsApiCapacity = null;
}

/** Credits observed since the current population run reset its counter. */
export function getLastOddsApiRunCost(): number {
  return lastOddsApiRunCost;
}

export function resetLastOddsApiRunCost(): void {
  lastOddsApiRunCost = 0;
}

/** Log Odds API credit usage from a response so burn is observable vs. the plan cap. */
export function logOddsUsage(
  res: Response,
  label: string,
  purpose: OddsUsagePurpose = "board",
  sport?: string,
  markets: readonly string[] = [],
): void {
  const remainingHeader = res.headers.get("x-requests-remaining");
  const last = res.headers.get("x-requests-last");
  const usedHeader = res.headers.get("x-requests-used");
  if (remainingHeader !== null) {
    const parsed = Number(remainingHeader);
    if (!Number.isNaN(parsed)) lastOddsApiRemaining = parsed;
  }
  // remaining + used is the plan cap, which nothing else reports.
  if (remainingHeader !== null && usedHeader !== null) {
    const rem = Number(remainingHeader);
    const used = Number(usedHeader);
    if (!Number.isNaN(rem) && !Number.isNaN(used) && rem + used > 0) {
      lastOddsApiCapacity = rem + used;
    }
  }
  const cost = last != null ? Number(last) : 0;
  if (Number.isFinite(cost)) lastOddsApiRunCost += cost;
  const remaining =
    remainingHeader != null ? Number(remainingHeader) : undefined;
  const capacity = lastOddsApiCapacity;
  if (remainingHeader !== null || last !== null) {
    console.info(
      `[odds] purpose=${purpose} ${label}: cost=${last ?? "?"} remaining=${remainingHeader ?? "?"}`,
    );
  }
  // Scheduled, not fired-and-forgotten: an unawaited write here was being cut
  // off mid-transaction when the isolate froze, wedging a pooled connection
  // `idle in transaction` until it timed out. Telemetry must never cost the app
  // a connection.
  afterResponse(async () => {
    await persistOddsUsageDaily({
      purpose,
      sport: sport ?? null,
      cost: Number.isFinite(cost) ? cost : 0,
      remaining:
        remaining != null && Number.isFinite(remaining) ? remaining : null,
      capacity,
    });
    if (markets.length && Number.isFinite(cost) && cost > 0) {
      await persistOddsMarketUsageDaily({
        purpose,
        sport: sport ?? null,
        markets: [...new Set(markets)],
        cost,
      });
    }
  });
}

async function persistOddsUsageDaily(opts: {
  purpose: OddsUsagePurpose;
  sport: string | null;
  cost: number;
  remaining: number | null;
  capacity: number | null;
}): Promise<void> {
  const { hasOddsUsageDailyTable } =
    await import("@/lib/results/schema-features");
  if (!(await hasOddsUsageDailyTable())) return;

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const sportKey = opts.sport ?? "";
  await prisma.oddsUsageDaily.upsert({
    where: {
      date_purpose_sport: {
        date: today,
        purpose: opts.purpose,
        sport: sportKey,
      },
    },
    create: {
      date: today,
      purpose: opts.purpose,
      sport: sportKey,
      calls: 1,
      credits: opts.cost,
      remaining: opts.remaining,
      capacity: opts.capacity,
    },
    update: {
      calls: { increment: 1 },
      credits: { increment: opts.cost },
      remaining: opts.remaining,
      capacity: opts.capacity,
    },
  });
}

async function persistOddsMarketUsageDaily(opts: {
  purpose: OddsUsagePurpose;
  sport: string | null;
  markets: string[];
  cost: number;
}): Promise<void> {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const base = Math.floor(opts.cost / opts.markets.length);
  let remainder = opts.cost % opts.markets.length;
  try {
    for (const market of opts.markets) {
      const credits = base + (remainder > 0 ? 1 : 0);
      remainder = Math.max(0, remainder - 1);
      await prisma.oddsUsageMarketDaily.upsert({
        where: {
          date_purpose_sport_market: {
            date: today,
            purpose: opts.purpose,
            sport: opts.sport ?? "",
            market,
          },
        },
        create: {
          date: today,
          purpose: opts.purpose,
          sport: opts.sport ?? "",
          market,
          calls: 1,
          credits,
        },
        update: { calls: { increment: 1 }, credits: { increment: credits } },
      });
    }
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2021"
    ) {
      return;
    }
    throw error;
  }
}

export type OddsBoardMeta = {
  sport: string;
  supported: boolean;
  eventCount: number;
  warning?: string;
};

/** Safe diagnostics for empty odds boards (no secrets). */
export function buildOddsBoardMeta(
  sport: string,
  eventCount: number,
  opts?: { configured?: boolean; circuitBreak?: boolean },
): OddsBoardMeta {
  const configured = opts?.configured ?? Boolean(oddsApiKey());
  const supported = oddsAssistSupported(sport);
  let warning: string | undefined;

  if (!configured) {
    warning = "no_api_key";
  } else if (!supported) {
    warning = "unsupported_sport";
  } else if (opts?.circuitBreak) {
    warning = "circuit_break";
  } else if (eventCount === 0) {
    warning = "no_upcoming_events";
  }

  return { sport, supported, eventCount, warning };
}

const SOCCER_FETCH_PARALLEL = 3;
const TENNIS_FETCH_PARALLEL = 3;
/** Board cache window (seconds) — see the note at the fetch site. */
export const BOARD_TTL = 4 * 60 * 60;

/**
 * Odds API `/v4/sports` catalog — zero credits, cached an hour.
 *
 * Soccer and tennis both have one key per competition, so this is the only
 * source of truth for "what is in season right now". Failures return null so
 * callers can fall back rather than empty the board.
 */
async function fetchOddsSportsCatalog(): Promise<OddsApiSportRow[] | null> {
  if (!oddsApiKey()) return null;
  try {
    const { response: res } = await fetchWithOddsKeyRollover(
      (key) => `https://api.the-odds-api.com/v4/sports/?apiKey=${key}`,
      { next: { revalidate: 3600, tags: ["odds-sports-catalog"] } },
    );
    // Deliberately not logged as usage: the catalog endpoint is not billed.
    if (!res?.ok) {
      console.warn(`[odds] sports catalog: HTTP ${res?.status ?? "none"}`);
      return null;
    }
    const rows = (await res.json()) as OddsApiSportRow[];
    return Array.isArray(rows) ? rows : null;
  } catch (err) {
    console.warn("[odds] sports catalog fetch failed", err);
    return null;
  }
}

/**
 * Which soccer competitions are in season right now, from the Odds API catalog.
 *
 * `/v4/sports` costs ZERO credits and returns only in-season competitions, so
 * this is a free correction to a list that would otherwise be wrong for months
 * of every year. Cached for an hour — seasons don't turn over faster than that.
 * Returns null on any failure so the caller falls back to the static registry
 * rather than emptying the board.
 */
export async function fetchInSeasonSoccerLeagues(): Promise<
  SoccerLeague[] | null
> {
  const rows = await fetchOddsSportsCatalog();
  if (!rows) return null;
  // Every in-season competition, not the top ten. This is the CANDIDATE pool
  // that `selectPlayingSoccerLeagues` ranks by actual fixtures — cutting to
  // ten here on prestige order is what buried the competitions playing today
  // beneath five European leagues that had not started their season.
  const leagues = selectSoccerLeagues(rows, SOCCER_CANDIDATE_LIMIT);
  return leagues.length ? leagues : null;
}

/** Soccer board — fans out across SOCCER_LEAGUES with capped parallelism. */
export async function fetchSoccerBoard(
  opts?: OddsBoardOpts,
): Promise<OddsEvent[]> {
  if (!oddsApiKey()) return [];

  if (shouldSkipUncachedBoard(lastOddsApiRemaining, lastOddsApiCapacity)) {
    console.warn(
      `[odds] circuit-breaker active (remaining=${lastOddsApiRemaining}) — skipping soccer board`,
    );
    return [];
  }

  const preferred = opts?.books;
  const fetchLeague = async (leagueApiSport: string, leagueKey: string) => {
    const attempt = async (books: readonly string[] | undefined) => {
      // Soccer is the one sport that fans out over many competitions, so its
      // board is by far the most expensive to refresh. Selecting only in-season
      // competitions means every one of these calls now returns fixtures and is
      // therefore billed, where most used to be free no-ops — so the refresh
      // window widens to keep the monthly burn flat. Browsing tolerates a
      // slightly older price: the number that actually goes on the record is
      // re-fetched per event at submit time.
      const { response: res } = await fetchWithOddsKeyRollover(
        (key) =>
          surfaceOddsPath(
            leagueApiSport,
            key,
            books,
            opts?.markets?.length ? opts.markets : undefined,
          ),
        providerFetchInit(opts?.fresh, BOARD_TTL),
      );
      if (!res) return [] as OddsEvent[];
      logOddsUsage(
        res,
        `soccer ${leagueKey}`,
        "board",
        "SOCCER",
        opts?.markets?.length ? opts.markets : ["h2h", "spreads", "totals"],
      );
      if (!res.ok) {
        console.warn(`[odds] soccer ${leagueKey}: HTTP ${res.status}`);
        return [] as OddsEvent[];
      }
      const events = (await res.json()) as Parameters<
        typeof normalizeUpcomingEvent
      >[1][];
      return events
        .map((e) => normalizeUpcomingEvent("SOCCER", e, preferred, leagueKey))
        .filter((e) => e.selections.length > 0);
    };

    const board = await attempt(preferred);
    if (board.length > 0) return board;
    if (bookmakersQueryParam(preferred ?? [])) {
      return await attempt(undefined);
    }
    return board;
  };

  // Ask the catalog what is in season, then ask — for free — which of those are
  // actually playing. Falling back to the registry keeps the old behaviour when
  // the catalog is unreachable: degraded, never empty by construction.
  const discovered =
    (await fetchInSeasonSoccerLeagues()) ??
    SOCCER_LEAGUES.slice(0, SOCCER_LEAGUE_LIMIT);
  const selectedLeagues = new Set(opts?.leagues ?? []);
  const candidates = selectedLeagues.size
    ? discovered.filter(
        (league) =>
          selectedLeagues.has(league.key) ||
          selectedLeagues.has(league.oddsApiKey),
      )
    : discovered;
  const leagues = await selectPlayingSoccerLeagues(candidates);

  const all: OddsEvent[] = [];
  try {
    for (let i = 0; i < leagues.length; i += SOCCER_FETCH_PARALLEL) {
      const batch = leagues.slice(i, i + SOCCER_FETCH_PARALLEL);
      const chunk = await Promise.all(
        batch.map((l) => fetchLeague(l.oddsApiKey, l.key)),
      );
      all.push(...chunk.flat());
    }
    if (all.length === 0) {
      console.info(
        `[odds] soccer: 0 events across ${leagues.length} competitions` +
          ` (${leagues.map((l) => l.key).join(", ")})`,
      );
    }
    // Sort before the cap, or the cap silently decides the slate. MLS and the
    // Brazilian league post their whole remaining season at once, so 80 slots
    // filled in fetch order are 80 fixtures days away while tonight's match in
    // another competition never appears.
    return sortByKickoff(dedupeOddsEvents(all)).slice(0, 80);
  } catch (err) {
    console.warn("[odds] soccer board fetch failed", err);
    return [];
  }
}

/** Tennis board — fans out across in-season tournaments with capped parallelism. */
export async function fetchTennisBoard(
  opts?: OddsBoardOpts,
): Promise<OddsEvent[]> {
  if (!oddsApiKey()) return [];

  if (
    !circuitBreakSuspended &&
    shouldCircuitBreakTennisSurface(lastOddsApiRemaining)
  ) {
    console.warn(
      `[odds] tennis surface skipped (remaining=${lastOddsApiRemaining} < ${TENNIS_SURFACE_CREDIT_COST} credits)`,
    );
    return [];
  }

  const preferred = opts?.books;
  const fetchTour = async (tour: TennisTour) => {
    const attempt = async (books: readonly string[] | undefined) => {
      const { response: res } = await fetchWithOddsKeyRollover(
        (key) =>
          surfaceOddsPath(
            tour.oddsApiKey,
            key,
            books,
            opts?.markets?.length ? opts.markets : undefined,
          ),
        providerFetchInit(opts?.fresh, BOARD_TTL),
      );
      if (!res) return [] as OddsEvent[];
      logOddsUsage(
        res,
        `tennis ${tour.key}`,
        "board",
        "TENNIS",
        opts?.markets?.length ? opts.markets : ["h2h", "spreads", "totals"],
      );
      if (!res.ok) {
        console.warn(`[odds] tennis ${tour.key}: HTTP ${res.status}`);
        return [] as OddsEvent[];
      }
      const events = (await res.json()) as Parameters<
        typeof normalizeUpcomingEvent
      >[1][];
      return events
        .map((e) => normalizeUpcomingEvent("TENNIS", e, preferred, tour.key))
        .filter((e) => e.selections.length > 0);
    };

    const board = await attempt(preferred);
    if (board.length > 0) return board;
    if (bookmakersQueryParam(preferred ?? [])) {
      return await attempt(undefined);
    }
    return board;
  };

  const catalog = await fetchOddsSportsCatalog();
  if (!catalog) {
    console.warn("[odds] tennis: catalog unavailable — skipping board fetch");
    return [];
  }
  const selectedLeagues = new Set(opts?.leagues ?? []);
  const discovered = selectTennisTours(
    catalog,
    selectedLeagues.size ? 100 : TENNIS_CANDIDATE_LIMIT,
  );
  const candidates = selectedLeagues.size
    ? discovered.filter(
        (tour) =>
          selectedLeagues.has(tour.key) || selectedLeagues.has(tour.oddsApiKey),
      )
    : discovered;
  const tours = await selectPlayingTennisTours(candidates);

  const all: OddsEvent[] = [];
  try {
    for (let i = 0; i < tours.length; i += TENNIS_FETCH_PARALLEL) {
      const batch = tours.slice(i, i + TENNIS_FETCH_PARALLEL);
      const chunk = await Promise.all(batch.map((tour) => fetchTour(tour)));
      all.push(...chunk.flat());
    }
    if (all.length === 0) {
      console.info(
        `[odds] tennis: 0 events across ${tours.length} tournaments` +
          ` (${tours.map((tour) => tour.key).join(", ")})`,
      );
    }
    return sortByKickoff(dedupeOddsEvents(all)).slice(
      0,
      SURFACE_BOARD_EVENT_LIMIT,
    );
  } catch (err) {
    console.warn("[odds] tennis board fetch failed", err);
    return [];
  }
}

/**
 * How many in-season competitions to consider before ranking by fixtures.
 *
 * Generous because the probe that ranks them is free — the cost is bounded by
 * SOCCER_LEAGUE_LIMIT, which caps how many are actually priced.
 */
const SOCCER_CANDIDATE_LIMIT = 60;

/** How far ahead a fixture counts as "playing", for slate selection. */
const SOCCER_FIXTURE_WINDOW_HOURS = 72;
/** Free `/events` probes to run at once while ranking competitions. */
const SOCCER_PROBE_PARALLEL = 8;

/**
 * Narrow the in-season candidates to the competitions actually playing soon.
 *
 * `/v4/sports/{key}/events` returns fixtures WITHOUT odds and is not billed, so
 * this aims the paid odds calls instead of guessing with a prestige order that
 * knows nothing about the calendar. Cached for an hour: fixture lists move on
 * the order of days, and the probe must not become the expensive part.
 *
 * Any probe failure leaves that competition with no window, which sorts it into
 * the idle group rather than excluding it — a flaky probe degrades the ordering,
 * never the coverage.
 */
async function selectPlayingSoccerLeagues(
  candidates: readonly SoccerLeague[],
): Promise<SoccerLeague[]> {
  if (candidates.length <= SOCCER_LEAGUE_LIMIT) return [...candidates];

  const now = Date.now();
  const horizon = now + SOCCER_FIXTURE_WINDOW_HOURS * 3_600_000;
  const windows = new Map<string, LeagueFixtureWindow>();

  const probe = async (league: SoccerLeague) => {
    try {
      const { response: res } = await fetchWithOddsKeyRollover(
        (key) =>
          `https://api.the-odds-api.com/v4/sports/${league.oddsApiKey}/events/` +
          `?apiKey=${key}`,
        { next: { revalidate: 3600 } },
      );
      if (!res?.ok) return;
      const rows = (await res.json()) as Array<{ commence_time?: string }>;
      if (!Array.isArray(rows)) return;
      let upcoming = 0;
      let first: number | null = null;
      for (const row of rows) {
        const ms = Date.parse(row.commence_time ?? "");
        if (!Number.isFinite(ms) || ms < now) continue;
        if (ms <= horizon) upcoming += 1;
        if (first == null || ms < first) first = ms;
      }
      windows.set(league.oddsApiKey, { upcoming, firstKickoffMs: first });
    } catch {
      // Leave it unranked; it falls back to registry order.
    }
  };

  for (let i = 0; i < candidates.length; i += SOCCER_PROBE_PARALLEL) {
    await Promise.all(
      candidates.slice(i, i + SOCCER_PROBE_PARALLEL).map(probe),
    );
  }

  const selected = selectLeaguesWithFixtures(
    candidates,
    windows,
    SOCCER_LEAGUE_LIMIT,
    now,
  );
  console.info(
    `[odds] soccer slate: ${selected.map((l) => l.key).join(", ")}` +
      ` (from ${candidates.length} in season)`,
  );
  return selected;
}

/**
 * Narrow in-season tennis tournaments to the ones actually playing soon.
 *
 * Same free `/events` probe as soccer. Without it a hard ATP-first slice of
 * four can keep the listed US Open and drop Cincinnati while the Masters is
 * still on court.
 */
async function selectPlayingTennisTours(
  candidates: readonly TennisTour[],
): Promise<TennisTour[]> {
  if (candidates.length <= TENNIS_TOUR_LIMIT) return [...candidates];

  const now = Date.now();
  const horizon = now + SOCCER_FIXTURE_WINDOW_HOURS * 3_600_000;
  const windows = new Map<string, TennisFixtureWindow>();

  const probe = async (tour: TennisTour) => {
    try {
      const { response: res } = await fetchWithOddsKeyRollover(
        (key) =>
          `https://api.the-odds-api.com/v4/sports/${tour.oddsApiKey}/events/` +
          `?apiKey=${key}`,
        { next: { revalidate: 3600 } },
      );
      if (!res?.ok) return;
      const rows = (await res.json()) as Array<{ commence_time?: string }>;
      if (!Array.isArray(rows)) return;
      let upcoming = 0;
      let first: number | null = null;
      for (const row of rows) {
        const ms = Date.parse(row.commence_time ?? "");
        if (!Number.isFinite(ms) || ms < now) continue;
        if (ms <= horizon) upcoming += 1;
        if (first == null || ms < first) first = ms;
      }
      windows.set(tour.oddsApiKey, { upcoming, firstKickoffMs: first });
    } catch {
      // Leave it unranked; ATP-first order remains the fallback.
    }
  };

  for (let i = 0; i < candidates.length; i += SOCCER_PROBE_PARALLEL) {
    await Promise.all(
      candidates.slice(i, i + SOCCER_PROBE_PARALLEL).map(probe),
    );
  }

  const selected = selectTennisToursWithFixtures(
    candidates,
    windows,
    TENNIS_TOUR_LIMIT,
    now,
  );
  console.info(
    `[odds] tennis slate: ${selected.map((tour) => tour.key).join(", ")}` +
      ` (from ${candidates.length} in season)`,
  );
  return selected;
}

/**
 * Boards for a sport's extra Odds API keys — today, preseason.
 *
 * Each event is tagged with the key it came from so a pick logged against it
 * verifies against that same key. Failures are swallowed per key: a missing
 * preseason board must never empty the regular-season one.
 */
async function fetchExtraSportBoards(
  sclSport: string,
  preferred: readonly string[] | undefined,
  opts?: Pick<OddsBoardOpts, "markets" | "leagues" | "fresh">,
): Promise<OddsEvent[]> {
  const selectedLeagues = new Set(opts?.leagues ?? []);
  const extras = (ODDS_API_EXTRA_SPORTS[sclSport] ?? []).filter(
    (apiSport) =>
      selectedLeagues.size === 0 ||
      selectedLeagues.has(apiSport) ||
      selectedLeagues.has(extraSportLeagueTag(apiSport)),
  );
  if (!oddsApiKey() || extras.length === 0) return [];

  const boards = await Promise.all(
    extras.map(async (apiSport) => {
      try {
        if (!(await hasUpcomingSurfaceEvents(apiSport, opts?.fresh))) {
          return [] as OddsEvent[];
        }
        const { response: res } = await fetchWithOddsKeyRollover(
          (key) =>
            surfaceOddsPath(
              apiSport,
              key,
              preferred,
              opts?.markets?.length ? opts.markets : undefined,
            ),
          providerFetchInit(opts?.fresh, BOARD_TTL),
        );
        if (!res) return [] as OddsEvent[];
        logOddsUsage(
          res,
          `upcoming ${apiSport}`,
          "board",
          sclSport,
          opts?.markets?.length ? opts.markets : ["h2h", "spreads", "totals"],
        );
        if (!res.ok) return [] as OddsEvent[];
        const events = (await res.json()) as Parameters<
          typeof normalizeUpcomingEvent
        >[1][];
        return events
          .map((e) =>
            normalizeUpcomingEvent(
              sclSport,
              e,
              preferred,
              extraSportLeagueTag(apiSport),
            ),
          )
          .filter((e) => e.selections.length > 0);
      } catch {
        return [] as OddsEvent[];
      }
    }),
  );
  return boards.flat();
}

/** Upcoming games with moneyline + totals for a SCL sport. [] when no key/unsupported. */
export async function fetchUpcomingOdds(
  sclSport: string,
  opts?: OddsBoardOpts,
): Promise<OddsEvent[]> {
  if (sclSport === "SOCCER") return fetchSoccerBoard(opts);
  if (sclSport === "TENNIS") return fetchTennisBoard(opts);

  const apiSport = toOddsApiSport(sclSport);
  if (!oddsApiKey() || !apiSport) return [];

  if (shouldSkipUncachedBoard(lastOddsApiRemaining, lastOddsApiCapacity)) {
    console.warn(
      `[odds] circuit-breaker active (remaining=${lastOddsApiRemaining}) — skipping uncached board fetch for ${sclSport}`,
    );
    return [];
  }

  const preferred = opts?.books;
  const attempt = async (books: readonly string[] | undefined) => {
    // The pick entry page fans out across every board sport on mount, so this
    // window sets how often a browsing session bills the Odds API. At 120s a
    // handful of cappers browsing could re-bill every sport thirty times an
    // hour.
    //
    // This comment used to say the recorded price is re-fetched per event at
    // submit time. It is not, and has not been since the final odds check was
    // removed: `preparePlayLine` confirms the selection against the cached SCL
    // board and records the price as selected, deliberately, so logging keeps
    // working when a market moves or the provider is down. What that means for
    // this constant is that TTL is the whole story — a stale board here is a
    // stale price on the record, not something a later check corrects.
    const { response: res } = await fetchWithOddsKeyRollover(
      (key) =>
        surfaceOddsPath(
          apiSport,
          key,
          books,
          opts?.markets?.length ? opts.markets : undefined,
        ),
      providerFetchInit(opts?.fresh, BOARD_TTL),
    );
    if (!res) return [] as OddsEvent[];
    logOddsUsage(
      res,
      `upcoming ${sclSport}`,
      "board",
      sclSport,
      opts?.markets?.length ? opts.markets : ["h2h", "spreads", "totals"],
    );
    if (!res.ok) {
      console.warn(`[odds] upcoming ${sclSport}: HTTP ${res.status}`);
      return [] as OddsEvent[];
    }
    const events = (await res.json()) as Parameters<
      typeof normalizeUpcomingEvent
    >[1][];
    const board = dedupeOddsEvents(
      events
        .map((e) => normalizeUpcomingEvent(sclSport, e, preferred))
        .filter((e) => e.selections.length > 0),
    ).slice(0, SURFACE_BOARD_EVENT_LIMIT);
    return sclSport === "MMA" &&
      (!opts?.markets?.length || opts.markets.includes("h2h"))
      ? addEspnMmaWinningMethods(board)
      : board;
  };

  try {
    const primaryLive = await hasUpcomingSurfaceEvents(apiSport, opts?.fresh);
    if (!primaryLive) {
      console.info(
        `[odds] upcoming ${sclSport}: no fixtures in the slate window — skipping paid board`,
      );
    }
    const board = primaryLive ? await attempt(preferred) : [];
    // Preseason lives under its own sport key, so it is fetched alongside and
    // merged rather than replacing anything: during the crossover weeks both
    // slates are genuinely live.
    const extras = await fetchExtraSportBoards(sclSport, preferred, opts);
    if (board.length > 0 || extras.length > 0) {
      // Sort before the cap, or the cap silently decides the slate.
      // `attempt` already returned a capped regular-season list — books post
      // the whole season in August — so appending preseason and slicing again
      // threw every preseason game away after paying to fetch it. Ordering by
      // kickoff means the soonest games win the slots, which is what the board
      // is for: in August that is preseason, in September the regular season
      // reclaims them on its own.
      return sortByKickoff(dedupeOddsEvents([...board, ...extras])).slice(
        0,
        SURFACE_BOARD_EVENT_LIMIT,
      );
    }

    // Never empty the board solely because of a bookmakers filter — fall back to regions=us.
    if (bookmakersQueryParam(preferred ?? [])) {
      console.info(
        `[odds] upcoming ${sclSport}: bookmakers filter empty, falling back to regions=us`,
      );
      return await attempt(undefined);
    }
    console.info(`[odds] upcoming ${sclSport}: 0 usable events returned`);
    return board;
  } catch (err) {
    console.warn(`[odds] upcoming ${sclSport}: fetch failed`, err);
    return [];
  }
}

/**
 * One BUNDLED per-event odds call (featured + alternate + curated props), cached for
 * VERIFY_TTL_SECONDS. The provider call always uses shared regions=us data;
 * user book preferences are applied locally so all cappers reuse one snapshot.
 * Returns null when no key /
 * unsupported / fetch fails — caller marks SELF-REPORTED, never rejected.
 */
export async function fetchEventOddsForVerification(
  sclSport: string,
  eventId: string,
  opts?: OddsBoardOpts & {
    purpose?: OddsUsagePurpose;
    league?: string | null;
    /**
     * Request only these market keys instead of the full bundle.
     *
     * The Odds API bills per market per region, so the bundle that makes
     * browsing cheap (one cached call serving the board AND the submit-time
     * check) is pure waste for a caller that reads a single market. Closing-odds
     * snapshots run on cron against events nobody is browsing and use exactly
     * one market, so they were paying ~20x their cost to fill a cache entry
     * nothing else would read.
     */
    markets?: readonly string[];
  },
): Promise<RawEventOdds | null> {
  const apiSport = resolveOddsApiSport(sclSport, opts?.league);
  if (!apiSport) return null;
  const requested = opts?.markets?.length
    ? [...new Set(opts.markets)]
    : verificationMarkets(sclSport);
  const markets = requested.join(",");
  const purpose = opts?.purpose ?? "verify";
  const verificationClaim =
    purpose === "verify"
      ? await claimVerificationRequest({
          sport: sclSport,
          markets: requested,
        }).catch((error) => {
          console.error("[odds] verification controls unavailable", error);
          return {
            ok: false as const,
            reason: "Verification controls are temporarily unavailable.",
          };
        })
      : null;
  if (verificationClaim && !verificationClaim.ok) {
    console.warn(`[odds] verification blocked: ${verificationClaim.reason}`, {
      sport: sclSport,
      eventId,
      estimatedCredits: requested.length,
    });
    return null;
  }
  const cacheSeconds = verificationClaim?.ok
    ? verificationClaim.claim.cacheMinutes * 60
    : VERIFY_TTL_SECONDS;

  const attempt = async (books: readonly string[] | undefined) => {
    const { response: res } = await fetchWithOddsKeyRollover(
      (apiKey) =>
        `https://api.the-odds-api.com/v4/sports/${apiSport}/events/${eventId}/odds/` +
        `?apiKey=${apiKey}&${oddsScopeQuery(books)}&markets=${markets}&oddsFormat=american`,
      // A board buy is always a refresh: `odds-event-board-cache` decided the
      // saved board was due before calling.
      providerFetchInit(purpose === "board", cacheSeconds, [
        `odds-event:${eventId}`,
      ]),
    );
    if (!res) {
      if (verificationClaim?.ok) {
        await completeVerificationRequest(verificationClaim.claim, {
          ok: false,
          credits: 0,
          error: "No provider response.",
        });
      }
      return null;
    }
    logOddsUsage(res, `event ${eventId}`, purpose, sclSport, requested);
    if (verificationClaim?.ok) {
      const cost = Number(res.headers.get("x-requests-last"));
      await completeVerificationRequest(verificationClaim.claim, {
        ok: res.ok,
        credits: Number.isFinite(cost) ? cost : 0,
        error: res.ok ? undefined : `Provider returned HTTP ${res.status}.`,
      });
    }
    if (!res.ok) return null;
    return (await res.json()) as RawEventOdds;
  };

  try {
    return await attempt(undefined);
  } catch (error) {
    if (verificationClaim?.ok) {
      await completeVerificationRequest(verificationClaim.claim, {
        ok: false,
        credits: 0,
        error: error instanceof Error ? error.message : String(error),
      }).catch(() => undefined);
    }
    return null;
  }
}

/**
 * Fetch + verify a claimed pick price against the live market (one-sided implied-prob bound).
 * When `books` is non-empty, available prices are filtered to those books so verification
 * matches what the capper bets. Empty books = all books on the payload (regions=us).
 */
export async function verifyPick(params: {
  sclSport: string;
  eventId: string;
  marketKeys: string[];
  side: string;
  line?: number;
  player?: string;
  claimedAmerican: number;
  toleranceProb?: number;
  books?: readonly string[];
}): Promise<VerifyResult> {
  const event = await fetchEventOddsForVerification(
    params.sclSport,
    params.eventId,
    { books: params.books, markets: params.marketKeys },
  );
  if (!event) {
    return {
      status: "unverifiable",
      reason: "Odds unavailable for this event.",
    };
  }
  const bookKeys = (params.books ?? []).filter(isBookKey);
  const availableAmerican = collectAvailablePrices(
    event,
    {
      marketKeys: params.marketKeys,
      side: params.side,
      line: params.line,
      player: params.player,
    },
    bookKeys.length ? { bookKeys } : undefined,
  );
  return verifyOdds({
    claimedAmerican: params.claimedAmerican,
    availableAmerican,
    toleranceProb: params.toleranceProb,
  });
}

/**
 * Re-fetch event odds and return the live American for one board line (M5 guard).
 * `event` is null when the fetch failed; `liveAmerican` is null when the line is
 * suspended/unavailable on the requested book scope.
 */
export async function fetchLiveLine(params: {
  sclSport: string;
  eventId: string;
  marketKeys: string[];
  side: string;
  line?: number;
  player?: string;
  book?: string | null;
  books?: readonly string[];
}): Promise<{ event: RawEventOdds | null; liveAmerican: number | null }> {
  const event = await fetchEventOddsForVerification(
    params.sclSport,
    params.eventId,
    { books: params.books, markets: params.marketKeys },
  );
  if (!event) return { event: null, liveAmerican: null };
  const bookKeys = (params.books ?? []).filter(isBookKey);
  const book = params.book && isBookKey(params.book) ? params.book : null;
  const liveAmerican = liveLineAmerican(event, {
    marketKeys: params.marketKeys,
    side: params.side,
    line: params.line,
    player: params.player,
    bookKey: book,
    bookKeys,
  });
  return { event, liveAmerican };
}

/**
 * The full board for one event — featured + alternate game lines — reusing the cached per-event
 * verification fetch, so browsing and verifying the same event share a single credit spend.
 * Returns [] when the event can't be sourced (no key / unsupported / fetch failure).
 */
export async function fetchEventBoard(
  sclSport: string,
  eventId: string,
  opts?: OddsBoardOpts & {
    league?: string | null;
    /**
     * Kickoff, when the caller wants the one-buy timing rule applied.
     *
     * With one buy per event a day, a board bought while only part of the card
     * is open IS the board for the rest of the day. So the buy is held back
     * until the catalog shows most of what was asked for — or until last call,
     * after which whatever is priced beats nothing. The catalog read that
     * decides this costs a credit and spends no allowance, so a withheld pass
     * is cheap and the next one can still buy.
     */
    commenceTime?: string | null;
  },
): Promise<OddsSelection[]> {
  const wanted = withFeaturedGameLineCompanions(
    sclSport,
    opts?.markets?.length
      ? [...new Set(opts.markets)]
      : defaultExpandedBoardMarkets(sclSport),
  );
  if (wanted.length === 0) return [];
  const priced = await pricedExpandedMarkets(sclSport, eventId, wanted, opts);
  // Every wanted market read the catalog and none came back: no covered book is
  // pricing this fixture's expanded card. The odds call would bill for all of
  // them and return nothing, so it is not worth making.
  if (priced.length === 0) return [];
  // A held buy still takes the priced game lines when an alternate ladder is
  // open, so pulled props cannot hide a game's alt spreads and totals.
  const markets = opts?.commenceTime
    ? marketsToBuyNow({ priced, wanted, commenceTime: opts.commenceTime })
    : priced;
  if (markets.length === 0) return [];
  const event = await fetchEventOddsForVerification(sclSport, eventId, {
    ...opts,
    markets,
    purpose: "board",
  });
  if (!event) return [];
  return normalizeEventBoard(event, { ...opts, sport: sclSport });
}

/**
 * The subset of `wanted` that a covered book is actually pricing for this event.
 *
 * The odds endpoint bills `markets × regions` whether or not a market comes
 * back with anything, so a fixed 58-key MLB request pays for every prop no book
 * posts — on a full card that is the difference between finishing the slate and
 * running out of credits partway through it. `/events/{id}/markets` costs one
 * credit and says which keys are live.
 *
 * This ran only in `scripts/populate-odds-today.ts`, which needs a machine with
 * the production database. The scheduled population goes through this module
 * instead, so the saving never applied to the runs that actually keep the board
 * fresh — which is the whole population budget.
 */
async function pricedExpandedMarkets(
  sclSport: string,
  eventId: string,
  wanted: readonly string[],
  opts?: OddsBoardOpts & { league?: string | null },
): Promise<string[]> {
  if (wanted.length <= CATALOG_WORTH_READING_MARKETS) return [...wanted];
  const catalog = await fetchEventMarketCatalog(sclSport, eventId, opts);
  // A failed lookup returns [], and `intersectExpandedMarkets` reads that as
  // "unknown" and keeps the full list — a catalog outage must not empty the
  // board, only stop saving credits.
  return intersectExpandedMarkets(wanted, catalog);
}

/** Market keys any covered book prices for one event. One credit. */
async function fetchEventMarketCatalog(
  sclSport: string,
  eventId: string,
  opts?: OddsBoardOpts & { league?: string | null },
): Promise<string[]> {
  const apiSport = resolveOddsApiSport(sclSport, opts?.league);
  if (!apiSport) return [];
  try {
    const { response: res } = await fetchWithOddsKeyRollover(
      (apiKey) =>
        `https://api.the-odds-api.com/v4/sports/${apiSport}/events/${eventId}/markets` +
        `?apiKey=${apiKey}&${oddsScopeQuery(opts?.books)}`,
      { cache: "no-store" },
    );
    if (!res) return [];
    logOddsUsage(res, `event ${eventId} markets`, "board", sclSport, [
      "market_catalog",
    ]);
    if (!res.ok) return [];
    return eventMarketCatalogKeys(await res.json());
  } catch {
    return [];
  }
}
