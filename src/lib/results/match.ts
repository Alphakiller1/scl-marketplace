import { isMoneylineMarket } from "@/lib/market-kind";
import {
  isDistanceMarket,
  isMmaRoundMarket,
  isRoundBettingMarket,
  isTotalRoundsMarket,
  parseReachRoundMarket,
  parseRoundBettingSelection,
  parseTotalRoundsSelection,
  parseYesNoSelection,
  ROUND_SECONDS,
} from "@/lib/mma-round-markets";
import {
  resolveDistance,
  resolveReachRound,
  resolveRoundBetting,
  resolveTotalRounds,
} from "@/lib/results/mma-round-result";
import {
  MMA_WINNING_METHOD,
  mmaFighterKey,
  parseMmaWinningMethod,
  sameMmaBout,
} from "@/lib/mma-winning-method";
import { PROP_MARKET_LABEL } from "@/lib/odds-verify";
import { isPeriodMarket } from "@/lib/period-markets";
import { resolveKnownTeam } from "@/lib/teams";
import { canonicalNcaabTeamName } from "@/lib/results/ncaab-team-names";
import {
  isBttsMarket,
  isDoubleChanceMarket,
  isDrawNoBetMarket,
  parseBttsSelection,
  parseDoubleChanceSelection,
} from "@/lib/soccer-markets";
import {
  isTeamTotalMarket,
  parseTeamTotalSelection,
} from "@/lib/team-total-markets";
import { mmaFighterAliases } from "@/lib/results/mma-fighter-aliases";
import { soccerClubAliases } from "@/lib/results/soccer-club-aliases";
import { tennisGamesWon } from "@/lib/results/tennis-games";
import {
  lineScoresForFixture,
  type SettledGame,
} from "@/lib/results/settled-game";

/**
 * Pure play↔result matching (no DB, no server-only) so it's unit-testable.
 * Resolves a play to an outcome from settled games, or `null` when it can't be
 * graded confidently (left PENDING for manual review). Handles moneyline,
 * spreads, and game totals.
 */
export type GradablePlay = {
  id: string;
  sport: string;
  market: string;
  selection: string;
  oddsAmerican: number;
  units: number;
  eventId?: string | null;
  /** Board fixture label, normally "Away @ Home". */
  eventLabel?: string | null;
  side?: string | null;
  line?: number | null;
  homeTeam?: string | null;
  awayTeam?: string | null;
  /** Scheduled start, when the play was bound to a board event. */
  eventStartsAt?: Date | null;
  /**
   * Fallback date for scoping the name-matching pool. Imported legacy plays
   * carry the event time here (the extractor derives it from the legacy row's
   * date + time), so it is a reliable stand-in for eventStartsAt.
   */
  createdAt?: Date | null;
};

/**
 * Every market label the board stores for a player prop, normalized.
 *
 * The board writes the DISPLAY label ("Points"), not the Odds API key
 * ("player_points"), so the `market.includes("player")` test below never fired
 * for a board-entered prop. The stat-word test on the selection didn't catch
 * them either, because the board's prop selection text is `player side line`
 * ("Sabrina Ionescu Under 19.5") and names no stat.
 *
 * A prop that reaches `resolveOutcome` is graded as a GAME TOTAL: it sees
 * "under 19.5", adds the two final scores, and settles a 19.5-point player line
 * against a 178-point game. Both board props on record lost that way while
 * winning in reality.
 */
const PROP_MARKET_LABELS = new Set(
  Object.values(PROP_MARKET_LABEL).map((label) => norm(label)),
);

/** Player props / partial-game markets defer until a dedicated stats provider exists. */
export function isDeferredProp(play: GradablePlay): boolean {
  if (play.sport === "MMA" && play.market === MMA_WINNING_METHOD) return false;
  const market = norm(play.market);
  const selection = norm(play.selection);
  if (PROP_MARKET_LABELS.has(market)) return true;
  // A first-N-innings market must never fall through to the full-game
  // resolver — settling an F5 pick on the 9-inning final writes a result the
  // capper never bet. Explicit rather than relying on the substring rules below.
  if (isPeriodMarket(play.market)) return true;
  if (market.includes("prop") || market.includes("player")) return true;
  if (market.includes("inning") || selection.includes("first five"))
    return true;
  if (/\bf5\b/.test(selection) || selection.includes("innings")) return true;
  // A team total is not a game total. "Nationals TT O4.5" compared against both
  // teams' combined runs is a near-guaranteed spurious WIN.
  //
  // A board-written team total now settles properly against the named club's own
  // score, so it is NOT deferred — but only in the canonical form the board
  // writes. Free text that merely looks like one still is: resolving "TT" to a
  // club by guesswork is how the spurious win gets written anyway.
  if (isTeamTotalMarket(play.market)) {
    return parseTeamTotalSelection(play.selection) === null;
  }
  if (/\btt\b/.test(selection) || selection.includes("team total")) return true;
  if (
    /\b(points|rebounds|assists|yards|touchdowns|strikeouts|hits)\b/.test(
      selection,
    )
  ) {
    return true;
  }
  return false;
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9 ]/g, "")
    .trim();
}

/** Last tokens too generic to identify a club (e.g. American/National League). */
const WEAK_NICKNAMES = new Set([
  "league",
  "team",
  "club",
  "fc",
  "united",
  "city",
  "town",
  "stars",
  // Two MLB clubs end in "Sox", so the last-token fallback matched BOTH sides of
  // a White Sox @ Red Sox game and the matcher correctly refused to pick one.
  // Dropping it promotes the distinguishing word — "red" vs "white".
  "sox",
]);

/**
 * Does a play's text name this club, including by abbreviation?
 *
 * The name-shape rules below never matched an abbreviation: "TBR -147" shares no
 * substring with "Tampa Bay Rays" and its nickname "rays" appears nowhere in it.
 * The legacy platform writes abbreviations for some cappers, so those picks found
 * no game at all and sat PENDING indefinitely rather than failing loudly.
 *
 * Abbreviations resolve through the shared team registry — a strict, exact
 * lookup over each club's canonical abbr and aliases — so a short token only
 * matches when it is genuinely that club's code, never by coincidence.
 */
function mentionsName(text: string, team: string, sport?: string): boolean {
  const t = norm(text);
  const tn = norm(team);
  if (!t || !tn) return false;
  if (sport === "NCAAB" || sport === "NCAAF") {
    // College mascots are shared by dozens of schools. A fixture must name
    // the school; "Bulldogs" alone is never sufficient identity evidence.
    const target = resolveKnownTeam(team, "NCAAF");
    const school = text.replace(
      /\s+(?:[+-]\d|(?:ML|moneyline|over|under)\b).*$/i,
      "",
    );
    const named = resolveKnownTeam(school, "NCAAF");
    if (target && named) return target.key === named.key;
    if (sport === "NCAAB") {
      return canonicalNcaabTeamName(school) === canonicalNcaabTeamName(team);
    }
    return ` ${t} `.includes(` ${tn} `);
  }
  if (t.includes(tn) || (tn.includes(t) && t.length >= 4)) return true;
  const parts = tn
    .split(" ")
    .filter((p) => p.length > 2 && !WEAK_NICKNAMES.has(p));
  const nickname = parts.at(-1);
  if (nickname && t.includes(nickname)) return true;

  const target = sport ? resolveKnownTeam(team, sport) : null;
  if (!target) return false;
  return t
    .split(" ")
    .some(
      (token) =>
        token.length >= 2 &&
        resolveKnownTeam(token, sport!)?.key === target.key,
    );
}

function mentions(text: string, team: string, sport?: string): boolean {
  const key = sport?.trim().toUpperCase();
  if (key === "SOCCER") {
    return soccerClubAliases(team).some((alias) =>
      mentionsName(text, alias, sport),
    );
  }
  if (key === "MMA") {
    return mmaFighterAliases(team).some((alias) =>
      mentionsName(text, alias, sport),
    );
  }
  return mentionsName(text, team, sport);
}

/**
 * A signed handicap left in the selection that nothing has consumed.
 *
 * "HOU -1 (-124)" is a run line, but its trailing price stops the spread parser
 * anchoring on the number, so it used to reach the moneyline branch and settle
 * as if the handicap were not there — a different bet, and a different result
 * whenever the game lands on exactly that margin. Prices are excluded: three or
 * more digits is American odds, not a handicap.
 */
function hasUnreadHandicap(selection: string): boolean {
  return /(?:^|\s)[+-]\d{1,2}(?:\.\d)?(?=\s|$|\))/.test(selection.trim());
}

/** Parse "Brewers vs Reds" / "PHI / PIT" style matchup prefixes. */
function parseMatchupSides(text: string): { a: string; b: string } | null {
  const vs = text.match(
    /^(.+?)\s+vs\.?\s+(.+?)(?:\s+(?:over|under|o|u)\b.*)?$/i,
  );
  if (vs?.[1] && vs[2]) {
    return { a: vs[1].trim(), b: vs[2].trim() };
  }
  const slash = text.match(
    /^([A-Za-z .]{2,20})\s*\/\s*([A-Za-z .]{2,20})(?:\s|$)/,
  );
  if (slash?.[1] && slash[2]) {
    return { a: slash[1].trim(), b: slash[2].trim() };
  }
  return null;
}

/** Parse the board's explicit "Away @ Home" fixture label. */
function parseEventLabel(text: string): { a: string; b: string } | null {
  const at = text.match(/^\s*(.+?)\s+@\s+(.+?)\s*$/);
  if (at?.[1] && at[2]) {
    return { a: at[1].trim(), b: at[2].trim() };
  }
  return parseMatchupSides(text);
}

function teamsAreOpponents(a: string, b: string, game: SettledGame): boolean {
  const aHome = mentions(a, game.home, game.sport);
  const aAway = mentions(a, game.away, game.sport);
  const bHome = mentions(b, game.home, game.sport);
  const bAway = mentions(b, game.away, game.sport);
  return (aHome && bAway) || (aAway && bHome);
}

/**
 * How far a settled game's start may sit from the play's own event time and
 * still be considered the same fixture.
 *
 * This was 18h, which is almost exactly the gap between an afternoon game and
 * the previous evening's: a 14:10 ET play sits 18h from the 20:10 ET game the
 * night before, which is long final and sitting in the settled pool. Five
 * picks graded 2.2-2.8h after first pitch that way — mid-game, against the
 * wrong fixture — after the earlier scoping fix shipped.
 *
 * 4h still spans a doubleheader nightcap and imported timestamps that record
 * only the scheduled hour, while keeping the pool inside one fixture slot. A
 * genuinely postponed game now finds no match and waits for a later cron run,
 * which is the safe direction: PENDING is recoverable, a wrong public result
 * is not.
 */
const SAME_FIXTURE_WINDOW_MS = 4 * 60 * 60 * 1000;

/**
 * Bound board events carry the provider's scheduled start, so a cross-provider
 * join can be much tighter than an imported/free-text date match. Keeping this
 * below the usual doubleheader gap prevents a finished opener from settling a
 * still-live nightcap when only the opener exists in the settled pool.
 */
const BOUND_CROSS_PROVIDER_WINDOW_MS = 90 * 60 * 1000;

/**
 * College football kickoffs can move well past the listed time during severe
 * weather. ESPN records the actual kickoff while the Odds API id on the slip
 * keeps the scheduled one. Alabama–Florida State moved by 105 minutes, which
 * put the correct final just outside the generic 90-minute cross-provider
 * window. A college team cannot play two fixtures inside four hours, so the
 * ordinary same-fixture window remains unambiguous for NCAAF.
 */
const NCAAF_BOUND_WINDOW_MS = SAME_FIXTURE_WINDOW_MS;

/**
 * A postponed soccer fixture can move to the next day without preserving its
 * provider event id. Permit that wider join only when the board stored BOTH
 * clubs. A selection naming one club is not enough evidence for this window.
 */
const SOCCER_RESCHEDULE_WINDOW_MS = 36 * 60 * 60 * 1000;

/**
 * A UFC card runs much longer than a baseball game, and ESPN often stamps every
 * prelim with the card start. 90 minutes / 4 hours left those fights unmatched
 * against Odds API commence times on the same night.
 */
const MMA_FIXTURE_WINDOW_MS = 12 * 60 * 60 * 1000;

/**
 * Tennis matches slip when the previous court match runs long. Odds API keeps
 * the scheduled commence; ESPN stamps the actual start. Coco Gauff's
 * Cincinnati SF was 105 minutes later on ESPN than on the slip — inside a
 * tennis day, outside the 90-minute baseball nightcap window.
 */
const TENNIS_BOUND_WINDOW_MS = SAME_FIXTURE_WINDOW_MS;

/**
 * Order of play moves a tennis match by DAYS, not hours.
 *
 * A slam schedules by court and session, not by clock: a match listed for
 * Monday is played when the courts free up, and rain pushes a whole day into
 * the next. Measured against the US Open board on 2026-09-05, three stuck
 * plays were out by 21h, 22h and 34h, and every one of them existed on ESPN,
 * completed, the whole time. The 4h fixture window filtered the real match out
 * of the candidate pool, so they read as `event_not_found` for three days and
 * then became permanently `aged_out`.
 *
 * Same shape as the soccer reschedule window, and gated the same way: both
 * competitors must be known and exactly one candidate may match, so a wider
 * clock cannot pull in a different round. A given pairing happens once in a
 * draw.
 */
const TENNIS_RESCHEDULE_WINDOW_MS = 72 * 60 * 60 * 1000;

/**
 * How far a rescheduled fixture may move and still be joinable, per sport.
 *
 * Undefined for sports whose fixtures do not move: the tight window is the
 * only safe join there.
 */
function rescheduleWindowMs(sport: string): number | undefined {
  const key = sport.trim().toUpperCase();
  if (key === "SOCCER") return SOCCER_RESCHEDULE_WINDOW_MS;
  if (key === "TENNIS") return TENNIS_RESCHEDULE_WINDOW_MS;
  return undefined;
}

function fixtureWindowMs(sport: string): number {
  return sport.trim().toUpperCase() === "MMA"
    ? MMA_FIXTURE_WINDOW_MS
    : SAME_FIXTURE_WINDOW_MS;
}

function boundWindowMs(sport: string): number {
  const key = sport.trim().toUpperCase();
  if (key === "MMA") return MMA_FIXTURE_WINDOW_MS;
  if (key === "TENNIS") return TENNIS_BOUND_WINDOW_MS;
  if (key === "NCAAF") return NCAAF_BOUND_WINDOW_MS;
  return BOUND_CROSS_PROVIDER_WINDOW_MS;
}

/**
 * Restrict candidates to games plausibly on the same date as the play.
 *
 * Only applies when both sides carry a timestamp. If either is unknown we
 * cannot judge, so the full pool is returned and the caller behaves as before.
 */
function sameFixtureWindow(
  play: GradablePlay,
  games: SettledGame[],
): SettledGame[] {
  const when = play.eventStartsAt ?? play.createdAt;
  if (!when) return games;
  const anyDated = games.some((g) => g.startsAt);
  if (!anyDated) return games;
  const windowMs = fixtureWindowMs(play.sport);
  return games.filter(
    (g) =>
      !g.startsAt ||
      Math.abs(g.startsAt.getTime() - when.getTime()) <= windowMs,
  );
}

function sameBoundFixtureWindow(
  play: GradablePlay,
  games: SettledGame[],
): SettledGame[] {
  if (!play.eventStartsAt) return [];
  const windowMs = boundWindowMs(play.sport);
  return games.filter(
    (game) =>
      game.startsAt != null &&
      Math.abs(game.startsAt.getTime() - play.eventStartsAt!.getTime()) <=
        windowMs,
  );
}

/**
 * One candidate, or none.
 *
 * Each name-matching tier used to take the first hit, so when two games in the
 * window both fit — a doubleheader, or two clubs sharing a nickname token —
 * the result was decided by the order the provider happened to return. A
 * coin-flip is not a track record: an ambiguous play stays PENDING for manual
 * review instead of publishing a guess.
 */
function sole(matches: SettledGame[]): SettledGame | null {
  return matches.length === 1 ? matches[0]! : null;
}

export function findGame(
  play: GradablePlay,
  games: SettledGame[],
): SettledGame | null {
  const bySport = games.filter((g) => g.sport === play.sport);

  // Prefer the provider event id whenever that provider is available.
  //
  // This used to fall through to generic name matching when the event was
  // absent from the settled set — which is exactly the case while a game is
  // still being played. The settled pool spans two weeks of history, so
  // "Houston Astros" matched a different final game and graded a live pick.
  // Never use generic matching here; the only fallback below requires the full
  // stored fixture and timestamp to identify a cross-provider copy.
  if (play.eventId) {
    const exact = bySport.find((g) => g.eventId === play.eventId);
    if (exact) return exact;

    // Provider ids are not portable: The Odds API stores a hexadecimal id on
    // the play while ESPN returns the same fixture under a numeric id. When the
    // paid provider is unavailable, require all of the independent fixture
    // evidence the board stored before accepting the free scoreboard copy. New
    // rows carry the full fixture. A short-lived legacy board bug omitted that
    // label, so those rows may recover from the named selection/side only when
    // one settled game occupies the same tight scheduled-start slot.
    const fixture =
      play.homeTeam && play.awayTeam
        ? { a: play.homeTeam, b: play.awayTeam }
        : play.eventLabel
          ? parseEventLabel(play.eventLabel)
          : null;
    const sameSlot = sameBoundFixtureWindow(play, bySport);
    if (fixture) {
      const bound = sole(
        sameSlot.filter((game) =>
          teamsAreOpponents(fixture.a, fixture.b, game),
        ),
      );
      if (bound) return bound;

      const rescheduleWindow = rescheduleWindowMs(play.sport);
      if (rescheduleWindow != null) {
        const rescheduled = sole(
          bySport.filter(
            (game) =>
              game.startsAt != null &&
              Math.abs(
                game.startsAt.getTime() - play.eventStartsAt!.getTime(),
              ) <= rescheduleWindow &&
              teamsAreOpponents(fixture.a, fixture.b, game),
          ),
        );
        if (rescheduled) return rescheduled;
      }

      // The play names both clubs and no settled game holds both. Never fall
      // back to matching one club: nicknames are shared across college
      // football, so "Rutgers Scarlet Knights" mentions "Army Black Knights".
      // With the four-hour NCAAF slot, Army–Temple (final) captured every
      // Rutgers -41.5/-42.5 while Rutgers–Howard was still at half-time and
      // settled them as LOSS against Army's margin. Wait for the real final.
      return null;
    }

    const namedTeam = sameSlot.filter((game) => {
      const text = `${play.selection} ${play.side ?? ""}`;
      const pickedHome = mentions(text, game.home, game.sport);
      const pickedAway = mentions(text, game.away, game.sport);
      return pickedHome !== pickedAway;
    });
    return sole(namedTeam);
  }

  // Plays with no eventId — every imported legacy pick — still reach the name
  // matching below, where the same stale-pool hazard applies: a pick logged
  // today matched the first same-team game in a fortnight of history and
  // settled against a result from days earlier. Confirmed in production, where
  // 28 picks graded within 1.5-2h of first pitch, i.e. mid-game. Scoping to the
  // play's own date means an unfinished game simply finds no match and waits
  // for the next cron run, which is the intended behaviour.
  const sportGames = sameFixtureWindow(play, bySport);

  // A play that records its own fixture needs no name guessing. Imported legacy
  // rows carry Home/Away from the source platform, which is the only thing that
  // can bind a bare "Over 7 total" — nothing in that selection names a game.
  if (play.homeTeam && play.awayTeam) {
    const bound = sportGames.filter((g) =>
      teamsAreOpponents(play.homeTeam!, play.awayTeam!, g),
    );
    if (bound.length) return sole(bound);
  }

  const matchup = parseMatchupSides(play.selection);
  if (matchup) {
    const both = sportGames.filter((g) =>
      teamsAreOpponents(matchup.a, matchup.b, g),
    );
    if (both.length) return sole(both);
  }

  const bySelection = sportGames.filter((g) => {
    const pickedHome =
      mentions(play.selection, g.home, g.sport) ||
      mentions(play.side ?? "", g.home, g.sport);
    const pickedAway =
      mentions(play.selection, g.away, g.sport) ||
      mentions(play.side ?? "", g.away, g.sport);
    return pickedHome !== pickedAway;
  });
  if (bySelection.length) return sole(bySelection);

  const byMarket = sportGames.filter(
    (g) =>
      mentions(play.market, g.home, g.sport) ||
      mentions(play.market, g.away, g.sport),
  );
  if (byMarket.length) return sole(byMarket);

  return null;
}

/**
 * Largest plausible handicap, used to tell a line from a price.
 *
 * The legacy platform writes moneylines as "TBR -147" — team plus American
 * price — which is the same shape as team-plus-handicap. Read naively, that
 * pick graded as a SPREAD of -147: a margin no baseball game reaches, so every
 * such play settled LOSS regardless of who won. No handicap in the sports SCL
 * carries approaches this, while any three-digit American price exceeds it.
 */
const MAX_PLAUSIBLE_HANDICAP = 60;

/**
 * Which club a play backs, as home/away against a settled game.
 * `null` = an explicit Draw selection; `undefined` = can't tell (→ defer).
 */
export function pickedSideForGame(
  play: Pick<GradablePlay, "selection" | "side">,
  game: SettledGame,
): boolean | null | undefined {
  const text = `${play.selection} ${play.side ?? ""}`;
  if (/\b(draw|tie)\b/i.test(text)) return null;
  const home =
    mentions(play.selection, game.home, game.sport) ||
    mentions(play.side ?? "", game.home, game.sport);
  const away =
    mentions(play.selection, game.away, game.sport) ||
    mentions(play.side ?? "", game.away, game.sport);
  if (home === away) return home ? fullNameSide(text, game) : undefined;
  return home;
}

/**
 * Break a tie when a pick "mentions" both clubs only through a shared nickname.
 *
 * Boise State Broncos @ Western Michigan Broncos: "Boise State Broncos -7"
 * contains "broncos", which is both clubs' nickname, so the pick named both
 * sides and sat PENDING forever. The club whose FULL name the pick spells out
 * is the one picked; if it spells out both, or neither, it stays undecided.
 */
function fullNameSide(text: string, game: SettledGame): boolean | undefined {
  const t = norm(text);
  const home = norm(game.home);
  const away = norm(game.away);
  const hasHome = Boolean(home) && t.includes(home);
  const hasAway = Boolean(away) && t.includes(away);
  if (hasHome === hasAway) return undefined;
  return hasHome;
}

/** Which club a bare team name backs: true = home, false = away, undefined = can't tell. */
function teamSide(team: string, game: SettledGame): boolean | undefined {
  const home = mentions(team, game.home, game.sport);
  const away = mentions(team, game.away, game.sport);
  if (home !== away) return home;
  return home ? fullNameSide(team, game) : undefined;
}

/** Read "Over 21.5" / "u 7" off a selection. */
function parseTotalFromSelection(
  selection: string,
): { side: "over" | "under"; line: number } | null {
  const match = selection
    .toLowerCase()
    .match(/\b(over|under|o|u)\b\D*(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const raw = match[1]!;
  const line = Number(match[2]);
  if (!Number.isFinite(line)) return null;
  return { side: raw === "u" || raw === "under" ? "under" : "over", line };
}

function gradeTotal(
  total: number,
  side: "over" | "under",
  line: number,
): "WIN" | "LOSS" | "PUSH" {
  if (total === line) return "PUSH";
  return (side === "over") === total > line ? "WIN" : "LOSS";
}

export function parseSpreadFromSelection(
  selection: string,
): { team: string; line: number } | null {
  const match = selection.match(/^(.+?)\s*([+-]\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const team = match[1]!.trim();
  const line = Number(match[2]);
  if (!team || Number.isNaN(line)) return null;
  if (Math.abs(line) > MAX_PLAUSIBLE_HANDICAP) return null;
  return { team, line };
}

function gradeSpread(
  game: SettledGame,
  pickedTeam: string,
  line: number,
): "WIN" | "LOSS" | "PUSH" | null {
  const pickedHome = teamSide(pickedTeam, game);
  if (pickedHome === undefined) return null;

  const teamMargin = pickedHome
    ? game.homeScore - game.awayScore
    : game.awayScore - game.homeScore;
  const adjusted = teamMargin + line;
  if (adjusted === 0) return "PUSH";
  return adjusted > 0 ? "WIN" : "LOSS";
}

/**
 * Markets that cannot be settled from a two-number scoreboard alone.
 *
 * Tennis spreads/totals are the current case: those numbers may count sets or
 * games, and the markets are priced in GAMES. They now settle whenever the
 * feed also reports the per-set line scores (`tennisGamesWon`); without them
 * the play stays PENDING for a human and must not mark the pipeline UNHEALTHY.
 */
export function isAutoGradeBlocked(
  play: Pick<GradablePlay, "sport" | "market">,
): boolean {
  return (
    play.sport.trim().toUpperCase() === "TENNIS" &&
    !isMoneylineMarket(play.market)
  );
}

/**
 * A tennis games spread or total, settled from the per-set line scores.
 *
 * Kept apart from the generic branches below on purpose. Those fall through to
 * a moneyline when they cannot read a line, and a games score must never grade
 * one: the player who wins more games is USUALLY the winner, not always, and
 * "usually" is not a track record. Anything this cannot read returns null and
 * waits for the manual queue, exactly as every tennis spread did before.
 */
function resolveTennisGamesMarket(
  play: GradablePlay,
  game: SettledGame,
  pool: SettledGame[],
): "WIN" | "LOSS" | "PUSH" | null {
  // The matched copy is usually the Odds API one — it carries the hash the play
  // is bound to and no line scores at all. Read them off whichever copy of the
  // same match has them, exactly as box-score grading reads the ESPN id.
  const lineScores = lineScoresForFixture(game, pool);
  const games = tennisGamesWon(lineScores ? { ...game, ...lineScores } : game);
  if (!games) return null;

  const market = norm(play.market);
  const isTotal =
    market.includes("total") ||
    /\b(o|u|over|under)\b/.test(norm(play.selection));
  const parsedTotal = parseTotalFromSelection(play.selection);
  if (isTotal) {
    if (!parsedTotal) return null;
    return gradeTotal(
      games.home + games.away,
      parsedTotal.side,
      parsedTotal.line,
    );
  }

  const isSpread =
    market.includes("spread") || (play.line != null && play.side != null);
  if (!isSpread) return null;
  const spread = parseSpreadFromSelection(play.selection);
  const line = play.line ?? spread?.line ?? null;
  if (line == null || Number.isNaN(line)) return null;
  return gradeSpread(
    { ...game, homeScore: games.home, awayScore: games.away },
    play.side ?? spread?.team ?? play.selection,
    line,
  );
}

/**
 * The copy of this bout that carries ESPN's official result.
 *
 * The odds provider can reverse the corners or date the bout after midnight.
 * Its copy then retains the exact event ID but has no official finish — so the
 * bout has to be found again across the pool, by fighters and start time.
 *
 * Shared by the Winning Method and the rounds markets: both read the same
 * official record, and splitting the lookup would let them disagree about
 * which bout they are settling.
 */
function officialMmaBout(
  play: GradablePlay,
  game: SettledGame,
  games: readonly SettledGame[],
): SettledGame | null {
  if (game.mmaFinish) return game;
  return sole(
    games.filter(
      (candidate) =>
        candidate.sport === "MMA" &&
        candidate.completed &&
        candidate.mmaFinish &&
        sameMmaBout(
          {
            ...game,
            startsAt: (game.startsAt ?? play.eventStartsAt)?.getTime() ?? NaN,
          },
          { ...candidate, startsAt: candidate.startsAt?.getTime() ?? NaN },
        ),
    ),
  );
}

/**
 * An MMA rounds market, settled from WHEN the bout ended.
 *
 * None of these can be read off a score. A bout's score is its winner flag
 * rendered 1-0, so the generic branches below would settle "Over 2.5 rounds"
 * against a total of 1 — a guaranteed LOSS on every Over and a free WIN on
 * every Under — and would read "Gane Round 2" as a plain Gane moneyline.
 *
 * Anything this cannot read confidently returns null and waits for the manual
 * queue: no finish time on any copy of the bout (every promotion the free UFC
 * feed does not cover), a fighter who is not in it, or free-text selections.
 */
function resolveMmaRoundMarket(
  play: GradablePlay,
  game: SettledGame,
  games: readonly SettledGame[],
): "WIN" | "LOSS" | "PUSH" | "VOID" | null {
  if (!game.completed) return null;
  const official = officialMmaBout(play, game, games);
  if (!official?.mmaFinish) return null;
  if (official.mmaFinish === "noContest") return "VOID";

  // The distance is the METHOD, so it settles without a clock.
  if (isDistanceMarket(play.market)) {
    const pick = parseYesNoSelection(play.selection);
    return pick ? resolveDistance(official.mmaFinish, pick) : null;
  }

  const round = official.mmaFinishRound;
  if (round == null) return null;
  // A decision ran the full scheduled distance, so the clock is the horn even
  // when the feed omits it. A stoppage without a clock cannot be timed, and a
  // total-rounds line must not be guessed at.
  const elapsedSeconds =
    official.mmaFinishClockSeconds ??
    (official.mmaFinish === "points" || official.mmaFinish === "draw"
      ? ROUND_SECONDS
      : null);

  const reachRound = parseReachRoundMarket(play.market);
  if (reachRound !== null) {
    const pick = parseYesNoSelection(play.selection);
    if (!pick) return null;
    return resolveReachRound({ round, elapsedSeconds: 0 }, reachRound, pick);
  }

  if (isTotalRoundsMarket(play.market)) {
    if (elapsedSeconds == null) return null;
    const parsed = parseTotalRoundsSelection(play.selection);
    return parsed
      ? resolveTotalRounds({ round, elapsedSeconds }, parsed.side, parsed.line)
      : null;
  }

  if (isRoundBettingMarket(play.market)) {
    const parsed = parseRoundBettingSelection(play.selection);
    if (!parsed) return null;
    const fighter = mmaFighterKey(parsed.fighter);
    const isHome = fighter === mmaFighterKey(game.home);
    const isAway = fighter === mmaFighterKey(game.away);
    if (!fighter || isHome === isAway) return null;
    if (game.homeScore === game.awayScore) {
      // No winner to compare against: a draw loses every round-betting
      // ticket, which `resolveRoundBetting` decides from the finish.
      return resolveRoundBetting(
        official.mmaFinish,
        { round, elapsedSeconds: 0 },
        false,
        parsed.round,
      );
    }
    const won = isHome === game.homeScore > game.awayScore;
    return resolveRoundBetting(
      official.mmaFinish,
      { round, elapsedSeconds: 0 },
      won,
      parsed.round,
    );
  }

  return null;
}

function resolveMmaWinningMethod(
  play: GradablePlay,
  game: SettledGame,
  games: readonly SettledGame[],
): "WIN" | "LOSS" | "VOID" | null {
  const pick = parseMmaWinningMethod(play.selection);
  if (!pick || !game.completed) return null;
  const fighter = mmaFighterKey(pick.fighter);
  const home = fighter === mmaFighterKey(game.home);
  const away = fighter === mmaFighterKey(game.away);
  if (!fighter || home === away) return null;

  const official = officialMmaBout(play, game, games);
  if (!official?.mmaFinish) return null;
  if (official.mmaFinish === "noContest") return "VOID";
  if (official.mmaFinish === "draw") {
    return game.homeScore === game.awayScore ? "LOSS" : null;
  }

  const winner = (bout: SettledGame) =>
    bout.homeScore === bout.awayScore
      ? null
      : mmaFighterKey(bout.homeScore > bout.awayScore ? bout.home : bout.away);
  const winningFighter = winner(official);
  if (!winningFighter || winningFighter !== winner(game)) return null;
  return fighter === winningFighter && pick.method === official.mmaFinish
    ? "WIN"
    : "LOSS";
}

export function resolveOutcome(
  play: GradablePlay,
  games: SettledGame[],
): "WIN" | "LOSS" | "PUSH" | "VOID" | null {
  const game = findGame(play, games);
  if (!game) return null;
  if (game.voided) return "VOID";
  if (play.sport === "MMA" && play.market === MMA_WINNING_METHOD) {
    return resolveMmaWinningMethod(play, game, games);
  }
  // ---- MMA rounds markets (total rounds, distance, reach round, round betting)
  //
  // MUST precede every branch below. "Total Rounds" contains the word "total"
  // and the total branch would settle it against the two fighters' scores —
  // 1-0 off the winner flag — so every Over loses and every Under wins for
  // free. "Gane Round 2" names a fighter, so the moneyline branch would read
  // it as a straight pick and pay out on a decision.
  if (play.sport === "MMA" && isMmaRoundMarket(play.market)) {
    return resolveMmaRoundMarket(play, game, games);
  }
  if (isDeferredProp(play)) return null;

  const market = norm(play.market);
  const selection = norm(play.selection);

  // ---- tennis: moneyline here, games markets on the line scores ----
  //
  // The scores feed reports a tennis match as two numbers, and a moneyline
  // needs only their order — whoever is higher won, whether the provider
  // counted sets or games. Every other tennis market needs to know WHICH, and
  // getting it wrong is not a near miss: "Swiatek -7.5" is a games handicap,
  // and settling it against a 2-0 set score reads as a 2-point margin and
  // books a confident LOSS on a bet that cleared by nine games.
  //
  // So the rest are settled from the per-set line scores instead, which say
  // games outright, and defer (null keeps the play PENDING) when the feed did
  // not report them — never graded on an assumption about the unit.
  if (isAutoGradeBlocked(play)) {
    return resolveTennisGamesMarket(play, game, games);
  }

  // ---- soccer both teams to score ("BTTS Yes") ----
  //
  // Ahead of the generic branches: "BTTS Yes" names no club and no number, so
  // nothing below can settle it correctly. The market settles on 90 minutes;
  // when the feed shows extra-time periods, the final score may include goals
  // the bet does not count, so it waits for manual grading.
  if (isBttsMarket(play.market)) {
    const side =
      parseBttsSelection(play.side ?? "") ?? parseBttsSelection(play.selection);
    if (!side) return null;
    const periods = Math.max(
      game.homePeriods?.length ?? 0,
      game.awayPeriods?.length ?? 0,
    );
    if (periods > 2) return null;
    const bothScored = game.homeScore > 0 && game.awayScore > 0;
    return (side === "Yes") === bothScored ? "WIN" : "LOSS";
  }

  // ---- soccer double chance ("Palace or Draw") ----
  //
  // MUST precede everything below. The selection names a club, so the moneyline
  // branch at the bottom reads it as a straight team pick and settles a drawn
  // match as a LOSS — on a ticket whose whole point was that the draw wins.
  if (isDoubleChanceMarket(play.market)) {
    const parsed = parseDoubleChanceSelection(play.selection);
    // Only the two shapes the provider writes resolve. Anything else stays
    // PENDING rather than being graded on a guess about which combination it
    // names.
    if (!parsed) return null;
    const isDraw = game.homeScore === game.awayScore;
    if (parsed.kind === "either-team") return isDraw ? "LOSS" : "WIN";
    if (isDraw) return "WIN";
    const pickedHome = teamSide(parsed.team, game);
    if (pickedHome === undefined) return null;
    const homeWon = game.homeScore > game.awayScore;
    return pickedHome === homeWon ? "WIN" : "LOSS";
  }

  // ---- soccer draw no bet ("Arsenal (DNB)") ----
  //
  // Also ahead of the moneyline branch, which settles a soccer draw as a LOSS.
  // Here the draw refunds the stake: PUSH. Like BTTS it settles on 90 minutes,
  // so a tie that went to extra time (level at 90, decided after) waits for
  // manual grading rather than settling on the extra-time score.
  if (isDrawNoBetMarket(play.market)) {
    const periods = Math.max(
      game.homePeriods?.length ?? 0,
      game.awayPeriods?.length ?? 0,
    );
    if (periods > 2) return null;
    if (game.homeScore === game.awayScore) return "PUSH";
    const pickedHome = teamSide(play.side ?? play.selection, game);
    if (pickedHome === undefined) return null;
    const homeWon = game.homeScore > game.awayScore;
    return pickedHome === homeWon ? "WIN" : "LOSS";
  }

  // ---- team totals (one club's runs) ----
  //
  // MUST precede the game-total branch below, which triggers on
  // `market.includes("total")` — and "Team Total" contains "total". Reaching it
  // would settle "Nationals Over 4.5" against BOTH clubs' runs: a 3-2 game is 5
  // combined, a WIN on a bet the capper never made. Resolving here, against the
  // named club's own score, is the whole point of the market being separate.
  if (isTeamTotalMarket(play.market)) {
    const parsed = parseTeamTotalSelection(play.selection);
    // Only the canonical board-written form resolves. A free-text legacy pick
    // ("Nats TT O4.5") returns null and stays PENDING rather than being graded
    // on a guess about which club it names.
    if (!parsed) return null;
    const pickedHome = teamSide(parsed.team, game);
    if (pickedHome === undefined) return null;
    const teamScore = pickedHome ? game.homeScore : game.awayScore;
    if (teamScore === parsed.line) return "PUSH";
    const wentOver = teamScore > parsed.line;
    return (parsed.side === "Over") === wentOver ? "WIN" : "LOSS";
  }

  // ---- totals (over/under a number) ----
  const parsedTotal = parseTotalFromSelection(play.selection);
  const isTotal =
    market.includes("total") || /\b(o|u|over|under)\b/.test(selection);
  if (parsedTotal && isTotal) {
    return gradeTotal(
      game.homeScore + game.awayScore,
      parsedTotal.side,
      parsedTotal.line,
    );
  }

  // ---- spreads ----
  const isSpread =
    market.includes("spread") ||
    (play.line != null && play.side != null && !isTotal);
  if (isSpread) {
    const pickedTeam = play.side ?? play.selection;
    const line =
      play.line ?? parseSpreadFromSelection(play.selection)?.line ?? null;
    if (line == null || Number.isNaN(line)) return null;
    return gradeSpread(game, pickedTeam, line);
  }

  const spreadParsed = parseSpreadFromSelection(play.selection);
  if (
    spreadParsed &&
    (market.includes("spread") || /[+-]\d/.test(play.selection))
  ) {
    return gradeSpread(game, spreadParsed.team, spreadParsed.line);
  }

  // ---- moneyline (a team wins) ----
  //
  // Only when nothing in the selection says otherwise. A handicap the parser
  // above could not read — "HOU -1 (-124)", where the trailing price stops it
  // anchoring on the number — is a run line, and settling it as a moneyline
  // silently grades a bet the capper did not make. Defer instead.
  if (hasUnreadHandicap(play.selection)) return null;

  const pickedSide = pickedSideForGame(play, game);
  if (pickedSide === undefined) return null;

  const isTie = game.homeScore === game.awayScore;
  if (pickedSide === null) {
    return isTie ? "WIN" : "LOSS";
  }

  if (isTie) {
    return play.sport.trim().toUpperCase() === "SOCCER" ? "LOSS" : "PUSH";
  }

  const homeWon = game.homeScore > game.awayScore;
  return pickedSide === homeWon ? "WIN" : "LOSS";
}
