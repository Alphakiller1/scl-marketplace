import marks from "@/lib/pick-team-marks.json";
import { getTeamIdentity } from "@/lib/teams";

// Display-only IDs from ESPN's /sports/{sport}/{league}/teams rosters
// (including the soccer leagues in espn-soccer-leagues.ts) and CFL standings.
// Never add these aliases to the odds resolver or the results matcher.
function normalize(name: string) {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const bySport = new Map(
  Object.entries(marks).map(([sport, entries]) => [
    sport,
    new Map(Object.entries(entries).map(([name, id]) => [normalize(name), id])),
  ]),
);
export function pickTeam(name: string, sport: string) {
  const team = getTeamIdentity(name, sport);
  if (team.logoUrl) return team;
  const names = bySport.get(sport);
  const key = sport === "NCAAB" ? team.shortName : name;
  const id = names?.get(normalize(key));
  if (!id) return team;
  const slug = sport === "NCAAB" ? "ncaa" : sport.toLowerCase();
  return {
    ...team,
    shortName: sport === "SOCCER" || sport === "CFL" ? name : team.shortName,
    logoUrl:
      sport === "CFL"
        ? `https://content.cfl.ca/logos/${id}.svg`
        : `https://a.espncdn.com/i/teamlogos/${slug}/500/${id}.png`,
  };
}
