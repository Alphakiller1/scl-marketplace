import { NextResponse } from "next/server";

import { oddsApiKey } from "@/lib/odds-api";
import {
  loadCachedEventBoard,
  loadEventBoard,
} from "@/lib/odds-event-board-cache";
import { coalesceBoardSelections } from "@/lib/odds-board";
import { selectionAllowedForMarkets } from "@/lib/odds-control";
import { getManagedOddsSportControl } from "@/lib/odds-control-runtime";
import { leagueBuyLimit } from "@/lib/odds-league-buy-limits";
import { getCurrentUser } from "@/lib/session";

/**
 * Expanded board for a single event — featured + alternate game lines. Fetched lazily when a
 * capper opens an event on the entry form, so we only spend the per-event credit on games they
 * actually look at (and it shares the cached verification snapshot). Server-side so the key never
 * reaches the browser.
 * GET /api/odds/event?sport=NBA&eventId=abc123
 */
export async function GET(request: Request) {
  const startedAt = Date.now();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const sport = params.get("sport") ?? "";
  const eventId = params.get("eventId") ?? "";
  const league = params.get("league");
  let policy: Awaited<ReturnType<typeof getManagedOddsSportControl>> = null;
  try {
    policy = sport ? await getManagedOddsSportControl(sport) : null;
  } catch (error) {
    console.error("[odds-board] event owner controls unavailable", error);
    return NextResponse.json(
      { error: "Odds controls are temporarily unavailable." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const board =
    sport && eventId && (!policy || (policy.enabled && policy.expandedEnabled))
      ? policy
        ? await loadCachedEventBoard(
            sport,
            eventId,
            await leagueBuyLimit(sport),
          )
        : await loadEventBoard(sport, eventId, { league })
      : {
          selections: [],
          source: "provider_empty" as const,
          stale: false,
          savedAt: null,
        };
  const coalesced = coalesceBoardSelections(board.selections, sport);
  const selections = policy
    ? coalesced.filter((selection) =>
        selectionAllowedForMarkets(selection, policy.expandedMarkets),
      )
    : coalesced;
  if (selections.length === 0) {
    console.warn("[odds-board] event detail empty", {
      sport,
      hasEventId: Boolean(eventId),
      source: board.source,
      durationMs: Date.now() - startedAt,
    });
  } else {
    console.info("[odds-board] event detail ready", {
      sport,
      selectionCount: selections.length,
      source: board.source,
      stale: board.stale,
      durationMs: Date.now() - startedAt,
    });
  }
  return NextResponse.json(
    {
      selections,
      configured: Boolean(oddsApiKey()),
      // `savedAt` is the only capture time that is always known: a cached board
      // predates this request by however long, and the client cannot work that
      // out from the rows. Props had no per-row timestamp at all, so the board
      // read as live however old it was.
      meta: {
        source: board.source,
        stale: board.stale,
        savedAt: board.savedAt ?? null,
      },
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
