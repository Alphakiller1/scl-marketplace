/**
 * League identity + logos.
 *
 * A league that has a real logo shows it. Self-hosted PNGs under
 * `public/marks/leagues/` are the actual league marks, pulled from ESPN's
 * public CDN by `scripts/sync_league_marks.py` for nominative identification.
 * Four sports have no single league logo (see LEAGUE_SVG_MARKS) and keep a
 * drawn sport icon. Remote ESPN URLs, then colour initials, are the
 * LeagueMark onError fallbacks.
 */

import { SPORTS, type SportKey } from "@/lib/constants";
import { leagueInitials } from "@/lib/league-action";
import { leagueMarkSrc, normalizeLeagueKey } from "@/lib/mark-manifest";
import { readableTextColor } from "@/lib/teams";

export type LeagueIdentity = {
  key: string;
  name: string;
  /** Self-hosted mark or ESPN CDN league logo. */
  logoUrl?: string;
  primaryColor: string;
};

/** ESPN league logo stems under /i/teamlogos/leagues/500/{stem}.png */
const ESPN_LEAGUE_STEM: Partial<Record<string, string>> = {
  MLB: "mlb",
  WNBA: "wnba",
  NBA: "nba",
  NFL: "nfl",
  NHL: "nhl",
  SOCCER: "mls",
  MMA: "ufc",
  UFL: "ufl",
  PGA: "pgatour",
};

/**
 * Leagues whose mark ESPN serves from somewhere other than the leagues/500
 * directory. Both college sports are identified by the NCAA roundel.
 */
const ESPN_LEAGUE_URL: Partial<Record<string, string>> = {
  NCAAF: "https://a.espncdn.com/i/espn/misc_logos/500/ncaa.png",
  NCAAB: "https://a.espncdn.com/i/espn/misc_logos/500/ncaa.png",
};

const LEAGUE_COLORS: Partial<Record<string, string>> = {
  MLB: "#002d72",
  WNBA: "#fa4616",
  NBA: "#1d428a",
  NFL: "#013369",
  NHL: "#111111",
  NCAAF: "#0a5630",
  NCAAB: "#0033a0",
  SOCCER: "#2ecc71",
  MMA: "#c0392b",
};

export function espnLeagueLogoUrl(key: string): string | undefined {
  const upper = key.toUpperCase();
  const direct = ESPN_LEAGUE_URL[upper];
  if (direct) return direct;
  const stem = ESPN_LEAGUE_STEM[upper];
  if (!stem) return undefined;
  return `https://a.espncdn.com/i/teamlogos/leagues/500/${stem}.png`;
}

function resolveLeagueLogoUrl(key: string): string | undefined {
  // Prefer self-hosted marks (local PNG/SVG) for crisp dark-UI rendering and
  // fewer remote round-trips; fall back to ESPN CDN when no local file exists.
  return leagueMarkSrc(key) ?? espnLeagueLogoUrl(key);
}

const LEAGUE_BY_KEY = new Map<string, LeagueIdentity>();

for (const sport of SPORTS) {
  const key = sport.key;
  LEAGUE_BY_KEY.set(key.toUpperCase(), {
    key,
    name: sport.label,
    logoUrl: resolveLeagueLogoUrl(key),
    primaryColor: LEAGUE_COLORS[key] ?? "#6d28d9",
  });
}

/** Resolve a league/sport key or display name to a LeagueIdentity (always returns something). */
export function getLeagueIdentity(keyOrName: string): LeagueIdentity {
  const raw = keyOrName.trim();
  if (!raw) {
    return {
      key: "SCL",
      name: "SCL",
      primaryColor: "#6d28d9",
    };
  }
  const canonical = normalizeLeagueKey(raw);
  const byKey = LEAGUE_BY_KEY.get(canonical);
  if (byKey) return byKey;

  const upper = raw.toUpperCase();
  for (const league of LEAGUE_BY_KEY.values()) {
    if (league.name.toUpperCase() === upper) return league;
  }

  return {
    key: (canonical || upper).slice(0, 12),
    name: raw,
    primaryColor: "#6d28d9",
    logoUrl: resolveLeagueLogoUrl(canonical),
  };
}

export function leagueMarkInitials(league: LeagueIdentity): string {
  return leagueInitials(league.name || league.key);
}

export function leagueMarkTextColor(league: LeagueIdentity): string {
  return readableTextColor(league.primaryColor);
}

export type { SportKey };
