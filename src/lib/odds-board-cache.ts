import "server-only";

import { getCache } from "@vercel/functions";

import {
  fetchUpcomingOdds,
  getLastOddsApiCapacity,
  getLastOddsApiRemaining,
} from "@/lib/odds-api";
import {
  dropUnconfirmedMatchups,
  isSupersededByFresh,
  type OddsEvent,
} from "@/lib/odds-board";
import {
  shouldCircuitBreak,
  shouldCircuitBreakTennisSurface,
} from "@/lib/odds-budget";
import {
  readDurableOddsSnapshot,
  writeDurableOddsSnapshot,
} from "@/lib/odds-durable-cache";
import { archiveOddsEventIdentities } from "@/lib/odds-event-identity-cache";
import { freshestSnapshot } from "@/lib/odds-snapshot-freshness";

/**
 * Board prices are discovery data. Every submitted line is fetched again and
 * verified, so the discovery board can outlive the final recorded price.
 */
export const ODDS_BOARD_FRESH_SECONDS = 4 * 60 * 60;
// Keep durable last-good captures long enough to survive an extended provider,
// credit, scheduler, or deployment outage. Upcoming events are pruned after
// kickoff whenever a successful segment write occurs.
export const ODDS_BOARD_RETENTION_SECONDS = 30 * 24 * 60 * 60;

type OddsBoardSnapshot = {
  version: 1;
  sport: string;
  events: OddsEvent[];
  savedAt: number;
};

export type OddsBoardSource =
  | "provider"
  | "runtime_cache"
  | "stale_cache_only"
  | "stale_circuit_break"
  | "stale_provider_failure"
  | "cache_empty"
  | "circuit_break_empty"
  | "provider_empty";

export type LoadedOddsBoard = {
  events: OddsEvent[];
  source: OddsBoardSource;
  savedAt: number | null;
  stale: boolean;
};

const inFlight = new Map<string, Promise<LoadedOddsBoard>>();

function cacheKey(sport: string): string {
  return `board:v1:${sport.toUpperCase()}`;
}

function isOddsEvent(value: unknown): value is OddsEvent {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.sport === "string" &&
    typeof row.commenceTime === "string" &&
    typeof row.home === "string" &&
    typeof row.away === "string" &&
    Array.isArray(row.selections)
  );
}

export function parseOddsBoardSnapshot(
  value: unknown,
  sport: string,
): OddsBoardSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (
    row.version !== 1 ||
    row.sport !== sport.toUpperCase() ||
    typeof row.savedAt !== "number" ||
    !Number.isFinite(row.savedAt) ||
    !Array.isArray(row.events) ||
    !row.events.every(isOddsEvent)
  ) {
    return null;
  }
  return row as OddsBoardSnapshot;
}

async function readSnapshot(sport: string): Promise<OddsBoardSnapshot | null> {
  const key = cacheKey(sport);
  let runtime: OddsBoardSnapshot | null = null;
  try {
    runtime = parseOddsBoardSnapshot(
      await getCache({ namespace: "scl-odds" }).get(key),
      sport,
    );
  } catch (error) {
    console.warn("[odds-board-cache] read failed", {
      sport,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  // Both layers, then the newer one — see `freshestSnapshot`. Returning the
  // runtime value on a bare parse let a stale regional entry mask a newer
  // database snapshot, which is unrecoverable from outside the app: nothing
  // invalidates the `odds-board` tag and the entries hold a 30-day TTL.
  const durable = parseOddsBoardSnapshot(
    await readDurableOddsSnapshot(key),
    sport,
  );
  const snapshot = freshestSnapshot(runtime, durable);
  // Also on read: a surface refresh can be hours away, and a game that will
  // never be played should not stay pickable until then.
  return snapshot
    ? { ...snapshot, events: dropUnconfirmedMatchups(snapshot.events) }
    : null;
}

/** Read the shared board without spending provider credits. Used by health probes. */
export async function loadCachedOddsBoard(
  sport: string,
): Promise<LoadedOddsBoard> {
  const normalized = sport.toUpperCase();
  const cached = await readSnapshot(normalized);
  if (!cached) {
    return {
      events: [],
      source: "cache_empty",
      savedAt: null,
      stale: false,
    };
  }

  const stale = Date.now() - cached.savedAt > ODDS_BOARD_FRESH_SECONDS * 1_000;
  return {
    events: cached.events,
    source: stale ? "stale_cache_only" : "runtime_cache",
    savedAt: cached.savedAt,
    stale,
  };
}

async function writeSnapshot(
  sport: string,
  events: OddsEvent[],
): Promise<OddsBoardSnapshot> {
  const snapshot: OddsBoardSnapshot = {
    version: 1,
    sport: sport.toUpperCase(),
    events,
    savedAt: Date.now(),
  };
  await archiveOddsEventIdentities(events);
  await writeDurableOddsSnapshot(
    cacheKey(sport),
    snapshot,
    snapshot.savedAt,
    ODDS_BOARD_RETENTION_SECONDS,
  );
  try {
    await getCache({ namespace: "scl-odds" }).set(cacheKey(sport), snapshot, {
      ttl: ODDS_BOARD_RETENTION_SECONDS,
      tags: ["odds-board", `odds-board:${sport.toUpperCase()}`],
      name: `SCL ${sport.toUpperCase()} last-good board`,
    });
  } catch (error) {
    // Cache failure must not turn a healthy provider response into an empty UI.
    console.warn("[odds-board-cache] write failed", {
      sport,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
  return snapshot;
}

/** Replace one scheduled league segment without erasing other leagues or last-good data. */
export async function updateOddsBoardSegment(
  sport: string,
  _league: string | undefined,
  events: OddsEvent[],
): Promise<LoadedOddsBoard> {
  const normalized = sport.toUpperCase();
  const cached = await readSnapshot(normalized);
  if (events.length === 0) {
    return cached
      ? {
          events: cached.events,
          source: "stale_provider_failure",
          savedAt: cached.savedAt,
          stale: true,
        }
      : { events: [], source: "provider_empty", savedAt: null, stale: false };
  }
  const now = Date.now();
  const superseded = isSupersededByFresh(events);
  const retained = (cached?.events ?? []).filter((event) => {
    if (Date.parse(event.commenceTime) <= now) return false;
    // Preserve every future last-good event omitted by a partial response,
    // unless the response re-listed it — same id, or the same matchup on the
    // same slate day under a new id (a rescheduled game).
    return !superseded(event);
  });
  const merged = dropUnconfirmedMatchups(
    [...events, ...retained].filter(
      (event, index, all) =>
        all.findIndex((row) => row.id === event.id) === index,
    ),
  ).sort((a, b) => Date.parse(a.commenceTime) - Date.parse(b.commenceTime));
  const saved = await writeSnapshot(normalized, merged);
  return {
    events: merged,
    source: "provider",
    savedAt: saved.savedAt,
    stale: false,
  };
}

/** Database-only read-back used by cron so an ephemeral cache write cannot fake success. */
export async function loadDurableOddsBoard(
  sport: string,
): Promise<LoadedOddsBoard> {
  const normalized = sport.toUpperCase();
  const snapshot = parseOddsBoardSnapshot(
    await readDurableOddsSnapshot(cacheKey(normalized)),
    normalized,
  );
  return snapshot
    ? {
        events: snapshot.events,
        source: "runtime_cache",
        savedAt: snapshot.savedAt,
        stale: Date.now() - snapshot.savedAt > ODDS_BOARD_FRESH_SECONDS * 1_000,
      }
    : { events: [], source: "cache_empty", savedAt: null, stale: true };
}

async function refreshBoard(
  sport: string,
  cached: OddsBoardSnapshot | null,
): Promise<LoadedOddsBoard> {
  const events = dropUnconfirmedMatchups(await fetchUpcomingOdds(sport));
  if (events.length > 0) {
    const saved = await writeSnapshot(sport, events);
    return {
      events,
      source: "provider",
      savedAt: saved.savedAt,
      stale: false,
    };
  }

  // A timeout, quota response, or transient empty payload must never erase the
  // last board that successfully contained selectable events.
  if (cached?.events.length) {
    return {
      events: cached.events,
      source: "stale_provider_failure",
      savedAt: cached.savedAt,
      stale: true,
    };
  }

  return {
    events: [],
    source: "provider_empty",
    savedAt: null,
    stale: false,
  };
}

/**
 * Shared board loader. A user or sportsbook list is deliberately absent from
 * the key: regions=us is common data and preferences are applied after load.
 */
export async function loadOddsBoard(sport: string): Promise<LoadedOddsBoard> {
  const normalized = sport.toUpperCase();
  const cached = await readSnapshot(normalized);
  const ageMs = cached ? Date.now() - cached.savedAt : Number.POSITIVE_INFINITY;

  if (cached && ageMs <= ODDS_BOARD_FRESH_SECONDS * 1_000) {
    return {
      events: cached.events,
      source: "runtime_cache",
      savedAt: cached.savedAt,
      stale: false,
    };
  }

  if (
    normalized === "TENNIS"
      ? shouldCircuitBreakTennisSurface(getLastOddsApiRemaining())
      : shouldCircuitBreak(getLastOddsApiRemaining(), getLastOddsApiCapacity())
  ) {
    if (cached?.events.length) {
      return {
        events: cached.events,
        source: "stale_circuit_break",
        savedAt: cached.savedAt,
        stale: true,
      };
    }
    return {
      events: [],
      source: "circuit_break_empty",
      savedAt: null,
      stale: true,
    };
  }

  const existing = inFlight.get(normalized);
  if (existing) return existing;

  const pending = refreshBoard(normalized, cached).finally(() => {
    inFlight.delete(normalized);
  });
  inFlight.set(normalized, pending);
  return pending;
}
