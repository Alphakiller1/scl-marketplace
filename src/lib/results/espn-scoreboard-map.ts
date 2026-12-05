import { canonicalMmaFighterName } from "@/lib/results/mma-fighter-aliases";
import {
  type FightOutcome,
  parseClockSeconds,
  parseFightMethod,
} from "@/lib/results/mma-fight-result";
import { canonicalSoccerClubName } from "@/lib/results/soccer-club-aliases";
import type { SettledGame } from "@/lib/results/settled-game";

type EspnCompetitor = {
  homeAway?: string;
  score?: string | number;
  winner?: boolean;
  order?: number;
  linescores?: { value?: string | number; displayValue?: string | number }[];
  team?: { displayName?: string; name?: string; shortDisplayName?: string };
  athlete?: { displayName?: string; fullName?: string; shortName?: string };
};

function periodValues(
  competitor: EspnCompetitor | undefined,
): number[] | undefined {
  if (!competitor?.linescores?.length) return undefined;
  const values: number[] = [];
  for (const line of competitor.linescores) {
    const raw = line.value ?? line.displayValue;
    if (raw == null || String(raw).trim() === "") break;
    const value = Number(raw);
    if (!Number.isFinite(value)) break;
    values.push(value);
  }
  return values.length > 0 ? values : undefined;
}

type EspnEvent = {
  id?: string;
  /** ISO scheduled start. Date-scopes the name-matching fallback. */
  date?: string;
  competitions?: Array<{
    id?: string;
    competitors?: EspnCompetitor[];
    date?: string;
    status?: {
      type?: { completed?: boolean; name?: string };
      /** MMA: the round the bout ended in. */
      period?: number;
      /** MMA: time ELAPSED into that round at the finish, e.g. "3:23". */
      displayClock?: string;
    };
    /** Tennis reports the best-of here; the games markets need it. */
    format?: { regulation?: { periods?: number } };
    /**
     * Play-by-play markers. MMA states the method here and nowhere else:
     * `Unofficial Winner Submission` / `... Kotko` / `... Decision`.
     */
    details?: Array<{ type?: { text?: string } }>;
  }>;
  status?: { type?: { completed?: boolean; name?: string } };
};

/**
 * Canonical team labels so All-Star / league ML picks join cleanly.
 * ESPN uses "American All-Stars"; SCL slips often say "American League".
 */
export function canonicalizeEspnTeamName(name: string): string {
  const n = name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .trim();
  if (n.includes("american") && n.includes("all")) return "American League";
  if (n.includes("national") && n.includes("all")) return "National League";
  const trimmed = name.trim();
  const fighter = canonicalMmaFighterName(trimmed);
  if (fighter !== trimmed) return fighter;
  return canonicalSoccerClubName(trimmed);
}

export function yyyymmddUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

function competitorName(
  competitor: EspnCompetitor | undefined,
): string | undefined {
  const raw =
    competitor?.team?.displayName ??
    competitor?.team?.name ??
    competitor?.athlete?.displayName ??
    competitor?.athlete?.fullName ??
    competitor?.athlete?.shortName;
  const name = raw?.trim();
  return name ? name : undefined;
}

function competitorScore(
  competitor: EspnCompetitor | undefined,
): number | null {
  if (!competitor) return null;
  if (competitor.score != null && String(competitor.score).trim() !== "") {
    const scored = Number(competitor.score);
    if (Number.isFinite(scored)) return scored;
  }
  if (competitor.winner === true) return 1;
  if (competitor.winner === false) return 0;
  return null;
}

function pickHomeAway(teams: EspnCompetitor[]): {
  home?: EspnCompetitor;
  away?: EspnCompetitor;
} {
  const home = teams.find((team) => team.homeAway === "home");
  const away = teams.find((team) => team.homeAway === "away");
  if (home && away && home !== away) return { home, away };

  const byOrderHome = teams.find((team) => team.order === 2);
  const byOrderAway = teams.find((team) => team.order === 1);
  if (byOrderHome && byOrderAway && byOrderHome !== byOrderAway) {
    return { home: byOrderHome, away: byOrderAway };
  }

  if (teams.length >= 2) return { home: teams[1], away: teams[0] };
  return {};
}

function competitionCompleted(
  event: EspnEvent,
  comp: NonNullable<EspnEvent["competitions"]>[number] | undefined,
): boolean {
  if (
    comp?.status?.type?.completed === true ||
    comp?.status?.type?.name === "STATUS_FINAL"
  ) {
    return true;
  }
  // MLB/NBA scoreboards often stamp FINAL only on the event. MMA cards stamp
  // it per fight — never inherit the card-level flag onto a live bout.
  if (comp?.status != null) return false;
  return (
    event.status?.type?.completed === true ||
    event.status?.type?.name === "STATUS_FINAL"
  );
}

const VOID_STATUS = /STATUS_(?:POSTPONED|CANCELLED|CANCELED|NO_CONTEST)/i;

function competitionVoided(
  event: EspnEvent,
  comp: NonNullable<EspnEvent["competitions"]>[number] | undefined,
): boolean {
  const competitionStatus = comp?.status?.type?.name;
  if (competitionStatus) return VOID_STATUS.test(competitionStatus);
  return VOID_STATUS.test(event.status?.type?.name ?? "");
}

/**
 * Method, round and finish clock for a completed bout.
 *
 * Returns undefined unless ALL THREE read cleanly. A half-read fight is worse
 * than none: a round with no method would settle a total-rounds line while
 * leaving "by KO" to guess, and the resolvers are built to defer, not guess.
 * The method is deliberately allowed to be null — an unmodelled finish (a DQ,
 * a no-contest) still carries a real round and clock, so the rounds markets can
 * settle while the method markets defer.
 */
function fightOutcome(
  comp: NonNullable<EspnEvent["competitions"]>[number] | undefined,
): FightOutcome | undefined {
  const round = comp?.status?.period;
  if (typeof round !== "number" || !Number.isInteger(round) || round < 1) {
    return undefined;
  }
  const elapsedSeconds = parseClockSeconds(comp?.status?.displayClock ?? "");
  if (elapsedSeconds == null) return undefined;

  let method: FightOutcome["method"] = null;
  for (const detail of comp?.details ?? []) {
    const text = detail?.type?.text;
    if (!text || !/unofficial\s+winner/i.test(text)) continue;
    method = parseFightMethod(text);
    break;
  }

  const scheduledRounds = comp?.format?.regulation?.periods;
  return {
    method,
    round,
    elapsedSeconds,
    ...(typeof scheduledRounds === "number" && Number.isFinite(scheduledRounds)
      ? { scheduledRounds }
      : {}),
  };
}

export type EspnScoreboardPayload = { events?: EspnEvent[] };

export function mapEspnScoreboard(
  sclSport: string,
  payload: EspnScoreboardPayload,
): SettledGame[] {
  const out: SettledGame[] = [];
  for (const event of payload.events ?? []) {
    const competitions =
      event.competitions && event.competitions.length > 0
        ? event.competitions
        : [undefined];
    for (const comp of competitions) {
      const voided = competitionVoided(event, comp);
      if (!voided && !competitionCompleted(event, comp)) continue;

      const teams = comp?.competitors ?? [];
      const { home, away } = pickHomeAway(teams);
      const homeName = competitorName(home);
      const awayName = competitorName(away);
      if (!homeName || !awayName) continue;

      // A no-contest / no winner is 0-0 from the winner flags. That would PUSH
      // every moneyline. Skip rather than invent a result.
      const decided =
        home?.winner === true ||
        away?.winner === true ||
        (home?.score != null && String(home.score).trim() !== "") ||
        (away?.score != null && String(away.score).trim() !== "");
      const homeScore = voided ? 0 : competitorScore(home);
      const awayScore = voided ? 0 : competitorScore(away);
      if ((!voided && !decided) || homeScore == null || awayScore == null) {
        continue;
      }

      const regulationPeriods = comp?.format?.regulation?.periods;
      // A voided bout has no finish to describe, and every market on it is
      // VOID anyway — reading a round off a cancelled fight would be noise.
      const fight =
        !voided && sclSport.trim().toUpperCase() === "MMA"
          ? fightOutcome(comp)
          : undefined;
      const providerId = comp?.id ?? event.id;
      const rawDate = comp?.date ?? event.date;
      const startsAt = rawDate ? new Date(rawDate) : undefined;

      out.push({
        sport: sclSport,
        home: canonicalizeEspnTeamName(homeName),
        away: canonicalizeEspnTeamName(awayName),
        homeScore,
        awayScore,
        completed: true,
        ...(voided ? { voided: true } : {}),
        eventId: providerId ? `espn:${providerId}` : undefined,
        // The bare id box-score grading needs, kept where the merge can carry it
        // onto the Odds API copy of the same fixture.
        espnEventId: providerId ? String(providerId) : undefined,
        startsAt:
          startsAt && !Number.isNaN(startsAt.getTime()) ? startsAt : undefined,
        homePeriods: periodValues(home),
        awayPeriods: periodValues(away),
        ...(typeof regulationPeriods === "number" &&
        Number.isFinite(regulationPeriods)
          ? { regulationPeriods }
          : {}),
        ...(fight ? { fight } : {}),
      });
    }
  }
  return out;
}
