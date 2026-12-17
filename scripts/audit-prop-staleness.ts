/**
 * Report prop ladders whose cached main line no longer matches the book.
 *
 * Why this exists: props are bought once or twice a day, the scheduled runs
 * skip any event board younger than `expandedMaxAgeMinutes` (330 — five and a
 * half hours), and nothing re-prices a rung a book has already posted. So a
 * ladder captured in the morning keeps serving morning prices all evening, and
 * the rung that has since become the main line is still priced as the
 * alternate it was. That is how "Cam Spencer Over 6.5 Assists" was offered and
 * verified at Fanatics +150 at 17:42 ET on 2026-12-08 from an 09:50 ET board,
 * while DraftKings had moved the line from 5.5 to 6.5 and priced 6.5 at +112.
 *
 * ESPN publishes DraftKings' current line AND its opening line for free, with
 * no Odds API credits. A ladder where ESPN's current line differs from its open
 * is a ladder the market has moved; if our cached board still sits on the old
 * number, every price on it is stale. DraftKings standing in for the whole rail
 * is the point, not a shortcut: when DK moves a player a full point, the other
 * four books have moved too, and ESPN is the only free window we have.
 *
 * Read-only. No Odds API credits, no writes.
 *
 *   npx tsx scripts/audit-prop-staleness.ts            # NBA + WNBA, today
 *   npx tsx scripts/audit-prop-staleness.ts --sport NBA
 *   npx tsx scripts/audit-prop-staleness.ts --json
 */

import { prisma } from "@/lib/prisma";
import { ESPN_PROP_FILL_LEAGUES } from "@/lib/espn-draftkings-props";
import type { OddsSelection } from "@/lib/odds-board";

/** ESPN prop type name → the market label the board stores. */
const ESPN_TYPE_TO_MARKET: Readonly<Record<string, string>> = {
  "Total Points": "Points",
  "Total Rebounds": "Rebounds",
  "Total Assists": "Assists",
  "Total 3-Point Field Goals Made": "3-Pointers",
  "Total Three Point Field Goals Made": "3-Pointers",
  "Total Points, Rebounds, and Assists": "Pts+Reb+Ast",
  "Total Points and Assists": "Pts+Ast",
  "Total Points and Rebounds": "Pts+Reb",
  "Total Assists and Rebounds": "Reb+Ast",
};

const ESPN_CASINO_DRAFTKINGS = 100;

type EspnLadder = {
  player: string;
  market: string;
  openLine: number;
  currentLine: number;
  lastUpdated: string | null;
};

type Finding = {
  sport: string;
  eventId: string;
  eventLabel: string;
  boardAgeMinutes: number;
  player: string;
  market: string;
  boardMainLine: number | null;
  bookOpenLine: number;
  bookCurrentLine: number;
  /** Best rail price our board still offers on the book's CURRENT main line. */
  boardPriceAtCurrentLine: number | null;
  boardBookAtCurrentLine: string | null;
};

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

/** ESPN's scoreboard for a league on a date, as event id → "AWAY at HOME". */
async function espnEvents(
  leagueSlug: string,
  yyyymmdd: string,
): Promise<Map<string, { label: string; home: string; away: string }>> {
  const data = (await fetchJson(
    `https://site.api.espn.com/apis/site/v2/sports/basketball/${leagueSlug}/scoreboard?dates=${yyyymmdd}`,
  )) as {
    events?: {
      id: string;
      name?: string;
      competitions?: {
        competitors?: { homeAway?: string; team?: { displayName?: string } }[];
      }[];
    }[];
  };
  const out = new Map<string, { label: string; home: string; away: string }>();
  for (const e of data.events ?? []) {
    const cs = e.competitions?.[0]?.competitors ?? [];
    const home = cs.find((c) => c.homeAway === "home")?.team?.displayName ?? "";
    const away = cs.find((c) => c.homeAway === "away")?.team?.displayName ?? "";
    out.set(e.id, { label: e.name ?? `${away} at ${home}`, home, away });
  }
  return out;
}

const athleteNames = new Map<string, string>();

async function athleteName(
  leagueSlug: string,
  season: number,
  id: string,
): Promise<string> {
  const cached = athleteNames.get(id);
  if (cached) return cached;
  try {
    const d = (await fetchJson(
      `https://sports.core.api.espn.com/v2/sports/basketball/leagues/${leagueSlug}/seasons/${season}/athletes/${id}`,
    )) as { displayName?: string };
    const name = d.displayName ?? id;
    athleteNames.set(id, name);
    return name;
  } catch {
    athleteNames.set(id, id);
    return id;
  }
}

/** DK ladders for one ESPN event, one row per (player, market). */
async function espnLadders(
  leagueSlug: string,
  season: number,
  espnEventId: string,
): Promise<EspnLadder[]> {
  const d = (await fetchJson(
    `https://sports.core.api.espn.com/v2/sports/basketball/leagues/${leagueSlug}/events/${espnEventId}/competitions/${espnEventId}/odds/${ESPN_CASINO_DRAFTKINGS}/propBets?limit=1000`,
  )) as {
    items?: {
      athlete?: { $ref?: string };
      type?: { name?: string };
      odds?: { total?: { value?: string; open?: string } };
      lastUpdated?: string;
    }[];
  };
  const seen = new Set<string>();
  const out: EspnLadder[] = [];
  for (const it of d.items ?? []) {
    const market = ESPN_TYPE_TO_MARKET[it.type?.name ?? ""];
    if (!market) continue;
    const id = /athletes\/(\d+)/.exec(it.athlete?.$ref ?? "")?.[1];
    if (!id) continue;
    const cur = Number(it.odds?.total?.value);
    const open = Number(it.odds?.total?.open);
    if (!Number.isFinite(cur) || !Number.isFinite(open)) continue;
    // ESPN lists the Over and the Under as two rows carrying the same line;
    // one ladder per (player, market) is what we are after.
    const key = `${id}|${market}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      player: await athleteName(leagueSlug, season, id),
      market,
      openLine: open,
      currentLine: cur,
      lastUpdated: it.lastUpdated ?? null,
    });
  }
  return out;
}

/** The board's main line for a ladder: the rung that carries an Under. */
function boardMainLine(
  rows: readonly OddsSelection[],
  player: string,
  market: string,
): number | null {
  const under = rows.find(
    (s) =>
      s.player === player &&
      s.market === market &&
      s.side === "Under" &&
      typeof s.line === "number",
  );
  return under?.line ?? null;
}

function boardRowAt(
  rows: readonly OddsSelection[],
  player: string,
  market: string,
  line: number,
): OddsSelection | undefined {
  return rows.find(
    (s) =>
      s.player === player &&
      s.market === market &&
      s.side === "Over" &&
      s.line === line,
  );
}

function normalize(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z ]/gi, "")
    .trim()
    .toLowerCase();
}

async function main() {
  const onlySport = arg("--sport")?.toUpperCase();
  const asJson = process.argv.includes("--json");
  const sports = Object.keys(ESPN_PROP_FILL_LEAGUES).filter(
    (s) => !onlySport || s === onlySport,
  );
  const now = new Date();
  const yyyymmdd = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`;
  const season =
    now.getUTCMonth() >= 7 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();

  const findings: Finding[] = [];

  for (const sport of sports) {
    const leagueSlug = ESPN_PROP_FILL_LEAGUES[sport]!;
    const boards = await prisma.$queryRawUnsafe<
      { key: string; payload: unknown; savedAt: Date }[]
    >(
      `select key, payload, "savedAt" from scl."OddsCacheSnapshot"
         where key like $1 and "savedAt" > now() - interval '30 hours'`,
      `event-board:v1:${sport}:%`,
    );
    if (boards.length === 0) continue;

    const espnByDate = await espnEvents(leagueSlug, yyyymmdd);

    for (const board of boards) {
      const payload = board.payload as { selections?: OddsSelection[] };
      const rows = payload.selections ?? [];
      if (rows.length === 0) continue;
      const ageMinutes = Math.floor(
        (Date.now() - board.savedAt.getTime()) / 60_000,
      );
      const oddsEventId = board.key.split(":").pop() ?? board.key;

      // Our board keys on the Odds API's event id; ESPN keys on its own. Match
      // on the club pair, which both carry, rather than inventing a crosswalk.
      const boardClubs = new Set(
        rows.filter((s) => !s.player && s.side).map((s) => normalize(s.side)),
      );
      let match: { id: string; label: string } | null = null;
      for (const [id, ev] of espnByDate) {
        if (
          boardClubs.has(normalize(ev.home)) &&
          boardClubs.has(normalize(ev.away))
        ) {
          match = { id, label: ev.label };
          break;
        }
      }
      if (!match) continue;

      const ladders = await espnLadders(leagueSlug, season, match.id);
      const byName = new Map(
        rows
          .filter((s) => s.player)
          .map((s) => [normalize(s.player!), s.player!]),
      );

      for (const l of ladders) {
        if (l.openLine === l.currentLine) continue;
        const boardPlayer = byName.get(normalize(l.player));
        if (!boardPlayer) continue;
        const main = boardMainLine(rows, boardPlayer, l.market);
        if (main === null || main === l.currentLine) continue;
        const at = boardRowAt(rows, boardPlayer, l.market, l.currentLine);
        findings.push({
          sport,
          eventId: oddsEventId,
          eventLabel: match.label,
          boardAgeMinutes: ageMinutes,
          player: boardPlayer,
          market: l.market,
          boardMainLine: main,
          bookOpenLine: l.openLine,
          bookCurrentLine: l.currentLine,
          boardPriceAtCurrentLine: at?.oddsAmerican ?? null,
          boardBookAtCurrentLine: at?.book ?? null,
        });
      }
    }
  }

  if (asJson) {
    console.log(JSON.stringify(findings, null, 2));
  } else if (findings.length === 0) {
    console.log(
      "No prop ladder on a cached board has moved off its main line.",
    );
  } else {
    console.log(
      `${findings.length} prop ladder(s) priced off a main line the book has left:\n`,
    );
    for (const f of findings) {
      const price =
        f.boardPriceAtCurrentLine === null
          ? "no rung"
          : `${f.boardPriceAtCurrentLine > 0 ? "+" : ""}${f.boardPriceAtCurrentLine} (${f.boardBookAtCurrentLine ?? "?"})`;
      console.log(
        `${f.sport} ${f.eventLabel}  board ${f.boardAgeMinutes}m old\n` +
          `  ${f.player} ${f.market}: board main ${f.boardMainLine}, ` +
          `book ${f.bookOpenLine} -> ${f.bookCurrentLine}; ` +
          `board still offers ${f.bookCurrentLine} at ${price}`,
      );
    }
  }

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
