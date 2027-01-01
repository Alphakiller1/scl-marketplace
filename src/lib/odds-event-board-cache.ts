import "server-only";

import { getCache } from "@vercel/functions";

import {
  fetchEventBoard,
  getLastOddsApiCapacity,
  getLastOddsApiRemaining,
} from "@/lib/odds-api";
import type { OddsSelection } from "@/lib/odds-board";
import { shouldCircuitBreak } from "@/lib/odds-budget";
import {
  readDurableOddsSnapshot,
  readDurableOddsSnapshotKeys,
  writeDurableOddsSnapshot,
} from "@/lib/odds-durable-cache";
import {
  buysInBuyDay,
  eventBuyBudgetExhausted,
  recordEventBuy,
  recordTopUp,
  remainingEventBuys,
  resolveEventBuyLimit,
} from "@/lib/odds-event-buy-budget";
import { freshestSnapshot } from "@/lib/odds-snapshot-freshness";
import {
  addMissingEventBoardSelections,
  countPriceChanges,
  repriceEventBoardSelections,
  parseEventBoardSnapshot,
  type EventBoardSnapshot,
} from "@/lib/odds-event-board-contract";

export const ODDS_EVENT_FRESH_SECONDS = 10 * 60;
export const ODDS_EVENT_RETENTION_SECONDS = 30 * 24 * 60 * 60;

export type LoadedEventBoard = {
  selections: OddsSelection[];
  source:
    | "provider"
    | "runtime_cache"
    | "stale_circuit_break"
    | "stale_provider_failure"
    | "circuit_break_empty"
    | "provider_empty"
    | "daily_buy_cap";
  stale: boolean;
  savedAt: number | null;
};

export type CachedEventBoard = {
  selections: OddsSelection[];
  source: "runtime_cache" | "stale_cache_only" | "cache_empty";
  stale: boolean;
  savedAt: number | null;
  /** Paid refreshes this event has left today — 0 means it will not be re-bought. */
  buysRemaining: number;
  /** Paid refreshes already stamped on today's buy day. */
  buysToday: number;
  /** Team-total top-up attempts logged for this event (see `nextTopUpAt`). */
  topUps: number[];
  /** Late player-prop top-ups logged for this event (see `latePropTopUpAt`). */
  propTopUps: number[];
};

const inFlight = new Map<string, Promise<LoadedEventBoard>>();

function cacheKey(sport: string, eventId: string): string {
  return `event-board:v1:${sport.toUpperCase()}:${eventId}`;
}

async function readSnapshot(
  sport: string,
  eventId: string,
): Promise<EventBoardSnapshot | null> {
  const key = cacheKey(sport, eventId);
  let runtime: EventBoardSnapshot | null = null;
  try {
    runtime = parseEventBoardSnapshot(
      await getCache({ namespace: "scl-odds" }).get(key),
      sport,
      eventId,
    );
  } catch (error) {
    console.warn("[odds-event-cache] read failed", {
      sport,
      eventId,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  // Newer of the two layers — same reasoning as the shared board.
  const durable = parseEventBoardSnapshot(
    await readDurableOddsSnapshot(key),
    sport,
    eventId,
  );
  return freshestSnapshot(runtime, durable);
}

async function writeSnapshot(
  sport: string,
  eventId: string,
  selections: OddsSelection[],
  buys: readonly number[] = [],
  options: {
    savedAt?: number;
    topUps?: readonly number[];
    propTopUps?: readonly number[];
  } = {},
): Promise<EventBoardSnapshot> {
  const snapshot: EventBoardSnapshot = {
    version: 1,
    sport: sport.toUpperCase(),
    eventId,
    selections,
    savedAt: options.savedAt ?? Date.now(),
    buys: [...buys],
    topUps: [...(options.topUps ?? [])],
    propTopUps: [...(options.propTopUps ?? [])],
  };
  await writeDurableOddsSnapshot(
    cacheKey(sport, eventId),
    snapshot,
    snapshot.savedAt,
    ODDS_EVENT_RETENTION_SECONDS,
  );
  try {
    await getCache({ namespace: "scl-odds" }).set(
      cacheKey(sport, eventId),
      snapshot,
      {
        ttl: ODDS_EVENT_RETENTION_SECONDS,
        tags: ["odds-event-board", `odds-event-board:${eventId}`],
        name: `SCL ${sport.toUpperCase()} event board`,
      },
    );
  } catch (error) {
    console.warn("[odds-event-cache] write failed", {
      sport,
      eventId,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  return snapshot;
}

/**
 * Add rows from a source other than the Odds API to a board already bought.
 *
 * The top-up contract: nothing on the board is repriced, the buy and top-up
 * logs are untouched, and `savedAt` moves by a millisecond so this write wins
 * over the older layer without making the board look freshly bought.
 * Returns how many rows were added.
 */
export async function addEventBoardRows(
  sport: string,
  eventId: string,
  rows: readonly OddsSelection[],
): Promise<number> {
  const normalizedSport = sport.toUpperCase();
  const cached = await readSnapshot(normalizedSport, eventId);
  if (!cached || rows.length === 0) return 0;
  const selections = addMissingEventBoardSelections(cached.selections, rows);
  const added = selections.length - cached.selections.length;
  if (added === 0) return 0;
  await writeSnapshot(normalizedSport, eventId, selections, cached.buys ?? [], {
    savedAt: cached.savedAt + 1,
    topUps: cached.topUps ?? [],
    propTopUps: cached.propTopUps ?? [],
  });
  return added;
}

/** Read one expanded event board without refreshing or spending provider credits. */
/**
 * Which of these fixtures has never had an expanded board bought.
 *
 * The expanded pass iterates the slate the CACHED surface board held when it
 * started, and the provider only lists a fixture once a book has priced it. So
 * a game published after the pass — a Cubs matinee, a Dodgers game added over
 * breakfast — is not skipped, held or capped: it is never seen, and the run
 * reports a clean sweep of everything it did see. Asking the store which
 * fixtures have no board is the only way to notice from the outside.
 */
export async function eventsMissingBoard(
  sport: string,
  eventIds: readonly string[],
): Promise<string[]> {
  const upper = sport.toUpperCase();
  const present = await readDurableOddsSnapshotKeys(
    eventIds.map((eventId) => cacheKey(upper, eventId)),
  );
  return eventIds.filter((eventId) => !present.has(cacheKey(upper, eventId)));
}

export async function loadCachedEventBoard(
  sport: string,
  eventId: string,
  dailyBuyLimit?: number | null,
): Promise<CachedEventBoard> {
  const cached = await readSnapshot(sport.toUpperCase(), eventId);
  if (!cached) {
    return {
      selections: [],
      source: "cache_empty",
      stale: false,
      savedAt: null,
      buysRemaining: resolveEventBuyLimit(dailyBuyLimit),
      buysToday: 0,
      topUps: [],
      propTopUps: [],
    };
  }
  const stale = Date.now() - cached.savedAt > ODDS_EVENT_FRESH_SECONDS * 1_000;
  return {
    selections: cached.selections,
    source: stale ? "stale_cache_only" : "runtime_cache",
    stale,
    savedAt: cached.savedAt,
    buysRemaining: remainingEventBuys(cached.buys, Date.now(), dailyBuyLimit),
    buysToday: buysInBuyDay(cached.buys, Date.now()).length,
    topUps: cached.topUps ?? [],
    propTopUps: cached.propTopUps ?? [],
  };
}

async function refreshEventBoard(
  sport: string,
  eventId: string,
  cached: EventBoardSnapshot | null,
  league?: string | null,
  markets?: readonly string[],
  commenceTime?: string | null,
): Promise<LoadedEventBoard> {
  // Stamped before the call, so a slow provider response cannot roll the buy
  // into the next buy day and hand the event a fresh allowance.
  const boughtAt = Date.now();
  let selections: OddsSelection[] = [];
  try {
    selections = await fetchEventBoard(sport, eventId, {
      league,
      markets,
      commenceTime,
    });
  } catch (error) {
    console.warn("[odds-event-cache] provider refresh failed", {
      sport,
      eventId,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  if (selections.length > 0) {
    const merged = repriceEventBoardSelections(
      cached?.selections ?? [],
      selections,
      sport,
    );
    const retainedCachedRows = merged.length > selections.length;
    const saved = await writeSnapshot(
      sport,
      eventId,
      merged,
      recordEventBuy(cached?.buys, boughtAt),
      {
        topUps: cached?.topUps ?? [],
        propTopUps: cached?.propTopUps ?? [],
      },
    );
    return {
      selections: merged,
      source: "provider",
      stale: retainedCachedRows,
      savedAt: saved.savedAt,
    };
  }
  if (cached) {
    return {
      selections: cached.selections,
      source: "stale_provider_failure",
      stale: true,
      savedAt: cached.savedAt,
    };
  }
  return {
    selections: [],
    source: "provider_empty",
    stale: false,
    savedAt: null,
  };
}

/** Shared last-good cache for props, period markets, and alternate event lines. */
export async function loadEventBoard(
  sport: string,
  eventId: string,
  options: {
    forceRefresh?: boolean;
    league?: string | null;
    markets?: readonly string[];
    /**
     * Spend past the daily buy cap. Reserved for an owner explicitly forcing a
     * rebuild; every scheduled and on-demand path leaves it alone.
     */
    ignoreDailyBuyCap?: boolean;
    /**
     * This league's allowance. Omitted, the shared default applies — a caller
     * that does not know the league's setting must not get an unlimited one.
     */
    dailyBuyLimit?: number | null;
    /**
     * Kickoff. Supplied by the scheduled sweep so the one-buy timing rule
     * applies; an on-demand open leaves it off and takes whatever is priced.
     */
    commenceTime?: string | null;
  } = {},
): Promise<LoadedEventBoard> {
  const normalizedSport = sport.toUpperCase();
  const key = cacheKey(normalizedSport, eventId);
  const cached = await readSnapshot(normalizedSport, eventId);
  const ageMs = cached ? Date.now() - cached.savedAt : Number.POSITIVE_INFINITY;

  if (
    !options.forceRefresh &&
    cached &&
    ageMs <= ODDS_EVENT_FRESH_SECONDS * 1_000
  ) {
    return {
      selections: cached.selections,
      source: "runtime_cache",
      stale: false,
      savedAt: cached.savedAt,
    };
  }

  // The daily buy cap sits ABOVE the freshness window and above forceRefresh,
  // because it is the only limit that bounds total spend on one event.
  // `forceRefresh` means "ignore the freshness window" — the coverage warm loop
  // sets it on every event it touches, so if the cap deferred to it the cap
  // would not exist on the one path that spends the most.
  //
  // Returning the cached board is the right refusal: the prices are hours old at
  // worst, they are flagged stale, and the alternative is buying fifty markets
  // for a line that has barely moved.
  if (
    !options.ignoreDailyBuyCap &&
    eventBuyBudgetExhausted(cached?.buys, Date.now(), options.dailyBuyLimit)
  ) {
    console.info("[odds-event-cache] daily buy cap reached", {
      sport: normalizedSport,
      eventId,
      cap: resolveEventBuyLimit(options.dailyBuyLimit),
    });
    return {
      selections: cached?.selections ?? [],
      source: "daily_buy_cap",
      stale: true,
      savedAt: cached?.savedAt ?? null,
    };
  }

  // The breaker applies even to a forced refresh. `forceRefresh` means "ignore
  // the freshness window", not "ignore the credit reserve" — but it was doing
  // both, and the ONLY caller that sets it is the coverage warm loop, which is
  // also the most expensive path in the system at 44 MLB credits per event. So the
  // one safeguard that holds a reserve back was disabled on precisely the path
  // that can spend a whole plan in a single run, and every provider key drained
  // to exactly zero rather than stopping at its reserve.
  //
  // Zero is the worst place to stop: pick verification at submit time needs a
  // credit far more than a board warm does, and the reserve exists to keep one.
  if (shouldCircuitBreak(getLastOddsApiRemaining(), getLastOddsApiCapacity())) {
    if (cached) {
      return {
        selections: cached.selections,
        source: "stale_circuit_break",
        stale: true,
        savedAt: cached.savedAt,
      };
    }
    return {
      selections: [],
      source: "circuit_break_empty",
      stale: false,
      savedAt: null,
    };
  }

  const existing = inFlight.get(key);
  if (existing) return existing;
  const pending = refreshEventBoard(
    normalizedSport,
    eventId,
    cached,
    options.league,
    options.markets,
    options.commenceTime,
  ).finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}

export type EventBoardTopUp = {
  /** Rows the provider returned that the board did not already carry. */
  added: number;
  /** Rows on the board after the top-up. */
  selections: number;
  /** Book prices that moved, appeared or went away. Zero on an add-only ask. */
  repriced: number;
  /** Whether the provider returned any prices at all. */
  answered: boolean;
  outcome: "added" | "nothing_new" | "no_board" | "credit_reserve";
};

/**
 * Ask for a few markets on a board that already exists, and add what comes back.
 *
 * The path for the alternate team-total ladder, which books post game by game
 * and often hours after the rest of the card. It differs from a refresh in the
 * three ways that make it cheap to repeat:
 *
 * - it requests only `markets` — one or two keys, a credit or two a game;
 * - it adds rungs and never replaces a row the board already carries, unless
 *   the caller passes `reprice`;
 * - it logs a top-up, not a buy, so the day's buy allowance is untouched.
 *
 * `savedAt` moves by one millisecond, not to now. The prices already on the
 * board are exactly as old as they were, and every age decision — the freshness
 * window, `canSkipExpandedEvent` — must keep reading them that way. But it has
 * to move: the runtime cache is regional and wins ties, so a region still
 * holding the pre-top-up board at the same `savedAt` would keep serving the
 * thin board over the durable row.
 */
export async function topUpEventBoard(
  sport: string,
  eventId: string,
  options: {
    league?: string | null;
    markets: readonly string[];
    /**
     * Which attempt log this ask is charged to. Ladder asks (the default) space
     * and cap against `topUps`; a late prop ask is logged in `propTopUps`. A
     * combined ask logs both.
     */
    log?: { ladder?: boolean; props?: boolean };
    /**
     * Let the fresh prices replace the board's. Set whenever whole prop markets
     * are asked for: that response is paid for either way, and adding only its
     * new rungs left days-old prices beside current ones.
     *
     * `"board"` also stamps the board as captured now. Use it only when every
     * market the board carries was asked for.
     */
    reprice?: "asked" | "board";
  },
): Promise<EventBoardTopUp> {
  const normalizedSport = sport.toUpperCase();
  const cached = await readSnapshot(normalizedSport, eventId);
  if (!cached) {
    return {
      added: 0,
      selections: 0,
      repriced: 0,
      answered: false,
      outcome: "no_board",
    };
  }
  if (shouldCircuitBreak(getLastOddsApiRemaining(), getLastOddsApiCapacity())) {
    return {
      added: 0,
      selections: cached.selections.length,
      repriced: 0,
      answered: false,
      outcome: "credit_reserve",
    };
  }
  const attemptedAt = Date.now();
  let fresh: OddsSelection[] = [];
  try {
    fresh = await fetchEventBoard(normalizedSport, eventId, {
      league: options.league,
      markets: options.markets,
    });
  } catch (error) {
    console.warn("[odds-event-cache] top-up failed", {
      sport: normalizedSport,
      eventId,
      markets: options.markets,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  const answered = fresh.length > 0;
  const selections =
    options.reprice && answered
      ? repriceEventBoardSelections(cached.selections, fresh, normalizedSport)
      : addMissingEventBoardSelections(cached.selections, fresh);
  const repriced = options.reprice
    ? countPriceChanges(cached.selections, selections)
    : 0;
  // Rungs added plus book prices added to rungs already on the board.
  const bookSlots = (rows: readonly OddsSelection[]) =>
    rows.reduce((n, row) => n + Object.keys(row.bookPrices ?? {}).length, 0);
  const added =
    selections.length -
    cached.selections.length +
    (bookSlots(selections) - bookSlots(cached.selections));
  // Written even when nothing was added: the attempt is what spaces and caps
  // the next one.
  const logLadder = options.log?.ladder ?? true;
  const logProps = options.log?.props ?? false;
  await writeSnapshot(normalizedSport, eventId, selections, cached.buys ?? [], {
    savedAt:
      options.reprice === "board" && answered
        ? attemptedAt
        : cached.savedAt + 1,
    topUps: logLadder
      ? recordTopUp(cached.topUps, attemptedAt)
      : (cached.topUps ?? []),
    propTopUps: logProps
      ? recordTopUp(cached.propTopUps, attemptedAt)
      : (cached.propTopUps ?? []),
  });
  return {
    added,
    selections: selections.length,
    repriced,
    answered,
    outcome: added > 0 ? "added" : "nothing_new",
  };
}
