/**
 * Shared slip helpers — exact-leg identity, conflict keys, mode-switch utilities.
 * Pure functions so React state / context can own the slip array.
 */

import { MMA_WINNING_METHOD } from "@/lib/mma-winning-method";
import {
  isTeamTotalMarket,
  parseTeamTotalSelection,
} from "@/lib/team-total-markets";

export type SlipPick = {
  eventId: string;
  eventLabel?: string;
  market: string;
  side: string;
  line?: number;
  oddsAmerican: number;
  player?: string;
  selection?: string;
  book?: string;
  league?: string;
};

/** Full board selection held in the unified slip (M5 PR-3). */
export type SlipSelection = SlipPick & {
  /** Stable row id — usually {@link pickKey}. */
  id: string;
  selection: string;
  eventStartsAt: string;
  sport: string;
  league?: string;
  /** Per-line stake in Singles mode (ignored for parlay submit). */
  units: number;
  /** ISO when the line was tapped onto the slip (board capture clock for UI). */
  capturedAt: string;
  /** Analysis belongs to this straight pick, never to the whole singles batch. */
  notes: string;
  notesPublic: boolean;
  /** Daily 20u designation when this selection is submitted as a straight. */
  isSupermax: boolean;
};

export type SlipMode = "singles" | "parlay";

export type SlipConflictKind =
  | "duplicate"
  | "moneyline"
  | "spread"
  | "total"
  | "team_total"
  | "mma_winning_method"
  | "player_prop"
  | "same_team_ml_spread";

export type SlipConflict = {
  kind: SlipConflictKind;
  /** Index of the conflicting leg already on the slip. */
  index: number;
  /** Short toast copy explaining why the new leg was blocked. */
  message: string;
};

const GAME_MARKETS = {
  Moneyline: "moneyline",
  Spread: "spread",
  Total: "total",
} as const;

type GameMarket = keyof typeof GAME_MARKETS;

function isGameMarket(market: string): market is GameMarket {
  return market in GAME_MARKETS;
}

/**
 * Stable identity for an exact board line (event, market, player, side, point, price, book).
 * Used for selected-chip sync and exact-duplicate detection.
 */
export function pickKey(p: {
  eventId: string;
  market: string;
  side: string;
  line?: number;
  oddsAmerican: number;
  player?: string;
  book?: string;
}): string {
  return [
    p.eventId,
    p.market,
    p.player ?? "",
    p.side,
    p.line ?? "",
    p.oddsAmerican,
    p.book ?? "",
  ].join("|");
}

/**
 * Which club a team-total leg belongs to.
 *
 * A team total stores the club in its selection text ("Milwaukee Brewers Over
 * 2.5") and leaves `side` as plain Over/Under — the club appears nowhere else on
 * the pick. Anything that does not parse buckets on its own raw selection, so an
 * unrecognised label collides only with an identical one.
 */
function teamTotalClub(p: { side: string; selection?: string }): string {
  const selection = p.selection?.trim() ?? "";
  return (
    parseTeamTotalSelection(selection)?.team.toLowerCase() ??
    selection.toLowerCase()
  );
}

/**
 * Conflict bucket for a pick — same key means only one may live on the slip.
 *
 * - Game moneyline → one side per event
 * - Game spread (incl. alternate) → one spread per event
 * - Game total (incl. alternate) → one total per event
 * - Team total → one exact club + side + rung per event
 *   (other clubs and other rungs of the ladder stay allowed)
 * - Player prop → one side/line per event + market + player
 *   (different players in the same prop market stay allowed)
 */
export function conflictKey(p: {
  eventId: string;
  market: string;
  side: string;
  line?: number;
  player?: string;
  selection?: string;
}): string {
  if (isGameMarket(p.market)) {
    return `${p.eventId}|${GAME_MARKETS[p.market]}`;
  }
  // Team totals price ONE club's runs, so two of them in a game are two
  // different bets — "Brewers Over 2.5" and "Cubs Over 3.5" are no more
  // correlated than any other pair of legs, and stacking rungs of one club's
  // alternate ladder is a parlay cappers ask for by name.
  //
  // They fell into the prop bucket below, which keys on `player`. A team total
  // has no player, so every team-total leg in an event collapsed onto
  // `evt|prop|Team Total|` and the second one was refused — with a message
  // about "this player", who does not exist. Bucketing on the club, side and
  // rung keeps the one guard that is real (the same rung twice, e.g. tapped at
  // two books) and permits the rest.
  if (isTeamTotalMarket(p.market)) {
    return `${p.eventId}|team_total|${teamTotalClub(p)}|${p.side.trim().toLowerCase()}|${p.line ?? ""}`;
  }
  // Props (and any other non-game market): collide on event + market + player.
  return `${p.eventId}|prop|${p.market}|${p.player ?? ""}`;
}

const SAME_TEAM_ML_SPREAD_MESSAGE =
  "A Moneyline and a Spread on the same team can't be in one parlay.";

/**
 * Owner rule: a parlay may not hold a game Moneyline and a game Spread on the
 * same team in the same event (e.g. Bengals ML + Bengals -6). Each market has
 * its own conflict bucket, so this is a cross-bucket check on event + team.
 * Opposite teams (Bengals ML + Dolphins +6) stay allowed.
 */
function isSameTeamMlSpread(
  a: Pick<SlipPick, "eventId" | "market" | "side">,
  b: Pick<SlipPick, "eventId" | "market" | "side">,
): boolean {
  if (a.eventId !== b.eventId) return false;
  const pair =
    (a.market === "Moneyline" && b.market === "Spread") ||
    (a.market === "Spread" && b.market === "Moneyline");
  if (!pair) return false;
  const teamA = a.side.trim().toLowerCase();
  return teamA !== "" && teamA === b.side.trim().toLowerCase();
}

const MMA_WINNING_METHOD_PARLAY_MESSAGE =
  "A Winning Method pick can't be combined with another leg from the same fight.";

function isSameFightWinningMethod(a: SlipPick, b: SlipPick): boolean {
  return (
    a.eventId === b.eventId &&
    (a.market === MMA_WINNING_METHOD || b.market === MMA_WINNING_METHOD)
  );
}

function conflictKindFor(
  market: string,
): Exclude<
  SlipConflictKind,
  "duplicate" | "same_team_ml_spread" | "mma_winning_method"
> {
  if (market === "Moneyline") return "moneyline";
  if (market === "Spread") return "spread";
  if (market === "Total") return "total";
  if (isTeamTotalMarket(market)) return "team_total";
  return "player_prop";
}

function conflictMessage(
  kind: ReturnType<typeof conflictKindFor>,
  market: string,
): string {
  switch (kind) {
    case "moneyline":
      return "This parlay already has a Moneyline for this game.";
    case "spread":
      return "This parlay already has a Spread for this game.";
    case "total":
      return "This parlay already has a Total for this game.";
    case "team_total":
      return "This parlay already has that exact Team Total line. Other clubs and other rungs are fine.";
    case "player_prop":
      return `This parlay already has a ${market} pick for this player.`;
  }
}

/**
 * Find an exact duplicate or same-bucket conflict among existing legs.
 * Exact duplicates win over conflict messaging when both would match.
 */
export function findConflict(
  existingLegs: readonly SlipPick[],
  pick: SlipPick,
): SlipConflict | null {
  const nextPickKey = pickKey(pick);
  const nextConflictKey = conflictKey(pick);

  for (let i = 0; i < existingLegs.length; i++) {
    const leg = existingLegs[i];
    if (!leg) continue;
    if (pickKey(leg) === nextPickKey) {
      return {
        kind: "duplicate",
        index: i,
        message: "That leg is already in your slip",
      };
    }
  }

  for (let i = 0; i < existingLegs.length; i++) {
    const leg = existingLegs[i];
    if (!leg) continue;
    if (isSameFightWinningMethod(leg, pick)) {
      return {
        kind: "mma_winning_method",
        index: i,
        message: MMA_WINNING_METHOD_PARLAY_MESSAGE,
      };
    }
    if (conflictKey(leg) === nextConflictKey) {
      const kind = conflictKindFor(pick.market);
      return {
        kind,
        index: i,
        message: conflictMessage(kind, pick.market),
      };
    }
  }

  for (let i = 0; i < existingLegs.length; i++) {
    const leg = existingLegs[i];
    if (!leg) continue;
    if (isSameTeamMlSpread(leg, pick)) {
      return {
        kind: "same_team_ml_spread",
        index: i,
        message: SAME_TEAM_ML_SPREAD_MESSAGE,
      };
    }
  }

  return null;
}

export function canAddLeg(
  existingLegs: readonly SlipPick[],
  pick: SlipPick,
): boolean {
  return findConflict(existingLegs, pick) === null;
}

/** Map a board pick into a parlay leg payload ready for `append`. */
export function toSlipLeg(
  pick: SlipPick & {
    selection: string;
    eventStartsAt: string;
    sport: string;
  },
) {
  return {
    sport: pick.sport,
    league: pick.league,
    market: pick.market,
    selection: pick.selection,
    oddsAmerican: pick.oddsAmerican,
    eventId: pick.eventId,
    eventLabel: pick.eventLabel,
    eventStartsAt: pick.eventStartsAt,
    side: pick.side,
    line: pick.line,
    player: pick.player,
    book: pick.book,
  };
}

/** Build a slip selection from a board OddsPick-shaped object. */
export function toSlipSelection(
  pick: SlipPick & {
    selection: string;
    eventStartsAt: string;
    sport: string;
  },
  units: number,
  capturedAt: string = new Date().toISOString(),
): SlipSelection {
  return {
    id: pickKey(pick),
    sport: pick.sport,
    league: pick.league,
    market: pick.market,
    selection: pick.selection,
    oddsAmerican: pick.oddsAmerican,
    eventId: pick.eventId,
    eventLabel: pick.eventLabel,
    eventStartsAt: pick.eventStartsAt,
    side: pick.side,
    line: pick.line,
    player: pick.player,
    book: pick.book,
    units,
    capturedAt,
    notes: "",
    notesPublic: true,
    isSupermax: false,
  };
}

/**
 * Parlay conflicts already present in the slip (Singles→Parlay mode switch, and
 * the server-side guard in `createParlay`). Returns pairs of indices that share
 * a conflictKey, or pair a Moneyline with a Spread on the same team, but are not
 * exact duplicates.
 */
export function findInternalParlayConflicts(
  selections: readonly SlipPick[],
): Array<{ a: number; b: number; message: string }> {
  const out: Array<{ a: number; b: number; message: string }> = [];
  for (let i = 0; i < selections.length; i++) {
    for (let j = i + 1; j < selections.length; j++) {
      const a = selections[i]!;
      const b = selections[j]!;
      if (pickKey(a) === pickKey(b)) continue;
      if (isSameFightWinningMethod(a, b)) {
        out.push({ a: i, b: j, message: MMA_WINNING_METHOD_PARLAY_MESSAGE });
        continue;
      }
      if (isSameTeamMlSpread(a, b)) {
        out.push({ a: i, b: j, message: SAME_TEAM_ML_SPREAD_MESSAGE });
        continue;
      }
      if (conflictKey(a) !== conflictKey(b)) continue;
      const kind = conflictKindFor(b.market);
      out.push({ a: i, b: j, message: conflictMessage(kind, b.market) });
    }
  }
  return out;
}

/**
 * What stays in the slip after a batch of singles is logged.
 *
 * `unwrittenIndexes` are positions in the submitted batch, not line keys: two
 * team totals in one game share a line key, so a key could keep or drop the
 * wrong one. Anything added while the batch was saving is left alone.
 */
export function selectionsAfterBulkSubmit(
  current: readonly SlipSelection[],
  submittedIds: readonly string[],
  unwrittenIndexes: readonly number[],
): SlipSelection[] {
  const unwritten = new Set(unwrittenIndexes);
  const logged = new Set(submittedIds.filter((_, i) => !unwritten.has(i)));
  return current.filter((selection) => !logged.has(selection.id));
}

/** Selected-chip keys for GamePicker sync. */
export function selectedKeysFromSelections(
  selections: readonly SlipPick[],
): Set<string> {
  return new Set(selections.map((s) => pickKey(s)));
}

/** Seed every singles row with the parlay stake (Parlay→Singles, §2.4). */
export function seedSinglesUnitsFromParlayStake(
  selections: readonly SlipSelection[],
  parlayUnits: number,
): SlipSelection[] {
  return selections.map((s) => ({
    ...s,
    // A hidden Singles Supermax survives a temporary mode switch and must
    // retain its exact 20u stake when the capper switches back.
    units: s.isSupermax ? s.units : parlayUnits,
  }));
}
