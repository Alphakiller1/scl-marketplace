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
// Some football rows have a provider ID but no standard CDN image.
// Use the alternate asset when published, otherwise render initials immediately.
const footballMarks = new Map<string, string | null>([
  [
    "3111",
    "https://a.espncdn.com/guid/fe40f616-5dde-6dad-09f6-bb44f2c69b0c/logos/default.png",
  ],
  [
    "495",
    "https://a.espncdn.com/guid/d6be5503-833b-3256-6003-4463df263f45/logos/default.png",
  ],
  [
    "101442",
    "https://a.espncdn.com/guid/9840c56b-7307-362b-9947-6ce6f5161ebd/logos/default.png",
  ],
  [
    "511",
    "https://a.espncdn.com/guid/3dff9ade-9ade-896d-fa2c-2cebfd6ae828/logos/default.png",
  ],
  [
    "122775",
    "https://a.espncdn.com/guid/56ab1736-f69c-3334-8fd7-95f4f76976f7/logos/default.png",
  ],
  [
    "3077",
    "https://a.espncdn.com/guid/5dd8d441-ee03-d21f-09dd-f72518f7e136/logos/default.png",
  ],
  [
    "124179",
    "https://a.espncdn.com/guid/cb1cc6a4-cffe-3cdd-88c7-4a67fadd7cc0/logos/default.png",
  ],
  [
    "101161",
    "https://a.espncdn.com/guid/806e980e-483a-33a1-a821-11a127447207/logos/default.png",
  ],
  [
    "2890",
    "https://a.espncdn.com/guid/0f713f96-2156-0a66-f7a0-e162e9be8216/logos/default.png",
  ],
  [
    "129758",
    "https://a.espncdn.com/guid/9a1fec91-e27e-3fd7-8ed9-14316629feee/logos/default.png",
  ],
  [
    "2355",
    "https://a.espncdn.com/guid/dc48a172-86b5-806d-0fea-c23cb138123a/logos/default.png",
  ],
  ...[
    "134002",
    "108358",
    "124386",
    "3178",
    "2048",
    "488",
    "16111",
    "492",
    "2080",
    "129738",
    "2098",
    "2860",
    "3253",
    "3210",
    "108382",
    "507",
    "2985",
    "510",
    "2161",
    "513",
    "316",
    "2202",
    "2865",
    "2219",
    "125762",
    "527",
    "2248",
    "535",
    "108354",
    "111756",
    "2939",
    "547",
    "126110",
    "2324",
    "3209",
    "2877",
    "2347",
    "2770",
    "126146",
    "274",
    "2366",
    "561",
    "565",
    "2395",
    "134001",
    "3100",
    "2416",
    "2904",
    "425",
    "2824",
    "95",
    "3179",
    "599",
    "3236",
    "2831",
    "2615",
    "2562",
    "267",
    "616",
    "111610",
    "2595",
    "3254",
    "618",
    "620",
    "2637",
    "2646",
    "134000",
    "3214",
    "3237",
    "3212",
    "628",
    "3080",
    "2683",
    "630",
    "2691",
    "3211",
    "134087",
    "2912",
    "129741",
    "3130",
  ].map((id) => [id, null] as const),
]);

export function pickTeam(name: string, sport: string) {
  const team = getTeamIdentity(name, sport);
  if (sport === "NCAAF" && team.logoUrl) {
    const id = team.logoUrl.match(/\/(\d+)\.png$/)?.[1];
    const alternate = id && footballMarks.get(id);
    if (alternate !== undefined)
      return { ...team, logoUrl: alternate ?? undefined };
  }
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
