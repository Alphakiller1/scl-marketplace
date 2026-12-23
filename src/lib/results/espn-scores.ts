import "server-only";

import { espnMmaBoutUrl } from "@/lib/espn-mma-odds";
import { ROUND_SECONDS } from "@/lib/mma-round-markets";
import { espnMmaFinish, sameMmaBout } from "@/lib/mma-winning-method";
import { parseFinishRound } from "@/lib/results/mma-round-result";
import {
  competitorName,
  mapEspnScoreboard,
  type EspnScoreboardPayload,
  yyyymmddUtc,
} from "@/lib/results/espn-scoreboard-map";
import { espnSoccerLeagueSlug } from "@/lib/results/espn-soccer-leagues";
import { mapEspnTennisScoreboard } from "@/lib/results/espn-tennis-map";
import type { ResultsQueryScope } from "@/lib/results/provider";
import {
  mergeSettledGames,
  type SettledGame,
} from "@/lib/results/settled-game";

/** Days of ESPN scoreboard history to pull when Odds API lookback is exhausted. */
export const ESPN_HISTORICAL_SCOREBOARD_DAYS = 14;

export {
  canonicalizeEspnTeamName,
  mapEspnScoreboard,
  yyyymmddUtc,
} from "@/lib/results/espn-scoreboard-map";

/** SCL sport → ESPN site API path segment. */
const ESPN_SPORT_PATH: Record<string, { sport: string; league: string }> = {
  NFL: { sport: "football", league: "nfl" },
  NBA: { sport: "basketball", league: "nba" },
  NCAAF: { sport: "football", league: "college-football" },
  NCAAB: { sport: "basketball", league: "mens-college-basketball" },
  MLB: { sport: "baseball", league: "mlb" },
  NHL: { sport: "hockey", league: "nhl" },
  WNBA: { sport: "basketball", league: "wnba" },
  // ESPN's CFL calendar is stale (dated fetches empty). Cron scores CFL via
  // Odds API; this path is kept so a live card still maps if ESPN ever updates.
  CFL: { sport: "football", league: "cfl" },
  MMA: { sport: "mma", league: "ufc" },
};

/** Current ATP / WTA tournament cards — matches live under groupings. */
const ESPN_TENNIS_TOURS = ["atp", "wta"] as const;

/**
 * Page sizes for the FBS card. ESPN silently IGNORES `groups=80` once `limit`
 * passes its cap (somewhere between 500 and 900) and answers with the curated
 * 25-game Top-25 card instead — same 200, same shape, `groups: ["80"]` echoed
 * back, nothing to tell it apart. A limit of 1000 did exactly that from #680
 * (2026-09-23) on: Saturday 2026-09-26 returned 25 of 65 FBS finals and 26
 * plays sat PENDING a day while the grade job failed on every run.
 *
 * Two independent requests per day, merged: an explicit in-cap page and ESPN's
 * own default page. Either one alone covers the slate today; asking both means
 * one more silent contract change on ESPN's side cannot empty the card again.
 */
const NCAAF_FBS_LIMITS: readonly (number | null)[] = [300, null];

async function loadMmaFinishMethods(
  scoreboard: EspnScoreboardPayload,
  bouts: NonNullable<ResultsQueryScope["mmaWinningMethodBouts"]>,
) {
  for (const card of scoreboard.events ?? []) {
    const cardId = card.id;
    if (!cardId) continue;
    const matches = (card.competitions ?? []).filter((bout) => {
      if (!bout.id || !bout.status?.type?.completed) return false;
      const [first, second] = bout.competitors ?? [];
      const home = competitorName(first);
      const away = competitorName(second);
      const startsAt = Date.parse(bout.date ?? card.date ?? "");
      return (
        home &&
        away &&
        bouts.some((pick) => sameMmaBout(pick, { home, away, startsAt }))
      );
    });
    for (let index = 0; index < matches.length; index += 6) {
      await Promise.all(
        matches.slice(index, index + 6).map(async (bout) => {
          try {
            const response = await fetch(
              espnMmaBoutUrl(cardId, bout.id!, "status"),
              {
                next: { revalidate: 300 },
                signal: AbortSignal.timeout(4_000),
              },
            );
            if (!response.ok) return;
            const status = (await response.json()) as {
              type?: { completed?: boolean };
              result?: { name?: string };
              period?: number;
              clock?: number;
            };
            if (status.type?.completed) {
              bout.mmaFinish = espnMmaFinish(status.result?.name);
              // The same payload carries WHEN it ended, and this endpoint
              // reports the clock in seconds outright — no parsing, and more
              // precise than the scoreboard's display string.
              const round = parseFinishRound(status.period);
              if (round != null) {
                bout.mmaFinishRound = round;
                if (
                  typeof status.clock === "number" &&
                  Number.isFinite(status.clock) &&
                  status.clock >= 0 &&
                  status.clock <= ROUND_SECONDS
                ) {
                  bout.mmaFinishClockSeconds = status.clock;
                }
              }
            }
          } catch {
            // Leave the method pending when ESPN cannot confirm it.
          }
        }),
      );
    }
  }
}

async function fetchEspnScoreboardDay(
  sclSport: string,
  yyyymmdd: string,
  soccerLeague?: string,
  fbsLimit: number | null = null,
  mmaWinningMethodBouts?: ResultsQueryScope["mmaWinningMethodBouts"],
): Promise<SettledGame[]> {
  const soccerSlug =
    sclSport === "SOCCER" ? espnSoccerLeagueSlug(soccerLeague) : null;
  const path = soccerSlug
    ? { sport: "soccer", league: soccerSlug }
    : ESPN_SPORT_PATH[sclSport];
  if (!path) return [];

  // `site.api.espn.com` now returns an Akamai 403 from production and local
  // server runtimes. ESPN's web API hostname serves the same public scoreboard
  // contract without that block. NCAAF also needs an explicit FBS group; the
  // default card is curated and can omit an unranked opponent, leaving a
  // perfectly final spread unmatched until it ages out.
  const query = [`dates=${yyyymmdd}`];
  if (sclSport === "NCAAF") {
    query.push("groups=80");
    if (fbsLimit != null) query.push(`limit=${fbsLimit}`);
  }
  // The default college basketball card is ranked games only (18 of 182
  // opening-night finals). Division I and an explicit in-cap limit are needed.
  if (sclSport === "NCAAB") query.push("groups=50", "limit=300");
  const url =
    `https://site.web.api.espn.com/apis/site/v2/sports/${path.sport}/${path.league}/scoreboard` +
    `?${query.join("&")}`;
  try {
    const res = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(
        `[results] espn scoreboard ${sclSport} ${yyyymmdd} HTTP ${res.status}`,
      );
      return [];
    }
    const json = (await res.json()) as EspnScoreboardPayload;
    if (sclSport === "MMA" && mmaWinningMethodBouts?.length) {
      await loadMmaFinishMethods(json, mmaWinningMethodBouts);
    }
    return mapEspnScoreboard(sclSport, json);
  } catch (err) {
    console.error(`[results] espn scoreboard ${sclSport} ${yyyymmdd}:`, err);
    return [];
  }
}

async function fetchEspnTennisTour(
  tour: "atp" | "wta",
  day?: string,
): Promise<SettledGame[]> {
  const url =
    `https://site.web.api.espn.com/apis/site/v2/sports/tennis/${tour}/scoreboard` +
    (day ? `?dates=${day}` : "");
  try {
    const res = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[results] espn tennis ${tour} HTTP ${res.status}`);
      return [];
    }
    const json = (await res.json()) as Parameters<
      typeof mapEspnTennisScoreboard
    >[0];
    return mapEspnTennisScoreboard(json, tour);
  } catch (err) {
    console.error(`[results] espn tennis ${tour}:`, err);
    return [];
  }
}

/**
 * Historical final scores via ESPN public scoreboard (no Odds API credits).
 * Covers the cliff beyond The Odds API `daysFrom` max of 3.
 */
export function espnHistoricalResultsProvider(
  days = ESPN_HISTORICAL_SCOREBOARD_DAYS,
  now = new Date(),
): {
  name: string;
  fetchSettled(): Promise<SettledGame[]>;
  fetchSettledForSports(
    sports: string[],
    scope?: ResultsQueryScope,
  ): Promise<SettledGame[]>;
} {
  const dates: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    dates.push(yyyymmddUtc(d));
  }

  return {
    name: "espn-scoreboard",
    async fetchSettled() {
      return this.fetchSettledForSports(Object.keys(ESPN_SPORT_PATH));
    },
    async fetchSettledForSports(sports: string[], scope?: ResultsQueryScope) {
      const distinct = [...new Set(sports)];
      const standardSports = distinct.filter((s) => ESPN_SPORT_PATH[s]);
      const soccerLeagues = [
        ...new Set(scope?.soccerLeagues?.filter(Boolean) ?? []),
      ].filter((league) => espnSoccerLeagueSlug(league));
      // Current cards disappear when a tournament rolls over. Ask for the
      // pending fixtures' dates too, even beyond the default lookback. Dated
      // tennis cards contain the full tournament, including rescheduled rounds.
      const tennisDates = [...new Set(scope?.tennisEventDates ?? dates)].filter(
        (day) => /^\d{8}$/.test(day) && day <= yyyymmddUtc(now),
      );
      const requests = [
        ...standardSports.flatMap((sport) =>
          dates.flatMap((day) =>
            sport === "NCAAF"
              ? NCAAF_FBS_LIMITS.map((limit) =>
                  fetchEspnScoreboardDay(sport, day, undefined, limit),
                )
              : [
                  fetchEspnScoreboardDay(
                    sport,
                    day,
                    undefined,
                    null,
                    scope?.mmaWinningMethodBouts,
                  ),
                ],
          ),
        ),
        ...(distinct.includes("SOCCER")
          ? soccerLeagues.flatMap((league) =>
              dates.map((day) => fetchEspnScoreboardDay("SOCCER", day, league)),
            )
          : []),
      ];
      const batches = await Promise.all(requests);
      if (distinct.includes("TENNIS")) {
        const tennisRequests = [undefined, ...tennisDates].flatMap((day) =>
          ESPN_TENNIS_TOURS.map((tour) => ({ tour, day })),
        );
        const deadline = Date.now() + 60_000;
        // Bound fan-out and individual request duration during backlog recovery.
        for (let i = 0; i < tennisRequests.length; i += 4) {
          if (Date.now() >= deadline) {
            console.warn("[results] tennis history time budget reached", {
              remainingRequests: tennisRequests.length - i,
            });
            break;
          }
          batches.push(
            ...(await Promise.all(
              tennisRequests
                .slice(i, i + 4)
                .map(({ tour, day }) => fetchEspnTennisTour(tour, day)),
            )),
          );
        }
      }
      // ESPN scoreboards overlap, so flattening produces duplicates.
      //
      // At a combined event the ATP and WTA cards each carry the ENTIRE draw,
      // so every US Open match came back twice. Two copies of one match are not
      // two candidates: `findGame` takes a sole match and returns null on
      // ambiguity, so six completed moneylines went unmatched while both feeds
      // carried the result — then aged out permanently. Draw format is corrected
      // by the tennis mapper before deduplication; merging alone cannot fix it.
      return batches.reduce<SettledGame[]>(
        (merged, batch) => mergeSettledGames(merged, batch),
        [],
      );
    },
  };
}
