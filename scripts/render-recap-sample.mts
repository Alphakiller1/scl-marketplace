/**
 * Offline samples. Run from the repository root with
 * npx tsx --tsconfig scripts/tsconfig.scripts.json scripts/render-recap-sample.mts [directory]
 * No production records, site requests, or publishing credentials.
 */
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { loadImage } from "@napi-rs/canvas";
import {
  renderRecapServer,
  renderAdminRecapServer,
} from "@/lib/og/recap-canvas-server";
import {
  defaultRecapOptions,
  RECAP_PICK_LIMIT,
  type RecapData,
  type RecapPosition,
} from "@/lib/recaps";
import {
  defaultAdminRecapOptions,
  ADMIN_RECAP_FORMATS,
  type AdminRecapRow,
} from "@/lib/admin-recaps";
import type { RecapImageLoader, RecapImage } from "@/lib/recap-design";
import { computeCapperStats } from "@/lib/stats";
const output = resolve(process.argv[2] ?? "tmp/recap-samples");
await mkdir(output, { recursive: true });
const offline: RecapImageLoader = async (source) => {
  if (!/^\/assets\/scl\/recaps\/[a-z]+\.webp$/.test(source))
    throw Error("Only local recap artwork is available.");
  return (await loadImage(
    await readFile(join("public", source)),
  )) as unknown as RecapImage;
};
// Fixed dates and a repeatable mix of wins, losses and pushes make layout changes easy to compare.
const today = "2026-12-22",
  names = [
    "Northline Lab",
    "Baseline Desk",
    "Rim Index",
    "Blue Arc",
    "Fourth Lane",
    "Court Notes",
    "Side Street",
    "Atlas Board",
    "West Bench",
    "Motion Lab",
  ];
// A mix of game lines, props and a parlay, long and short, so the pick log
// sample shows both an untouched row and one cut to its column.
const selections = [
  "Boston Celtics -3.5",
  "Jayson Tatum Over 27.5 Points",
  "Under 221.5",
  "3-leg parlay",
  "Minnesota Timberwolves ML",
  "Anthony Edwards Over 6.5 Rebounds + Assists",
  "Denver Nuggets -6.5",
  "Shai Gilgeous-Alexander Over 32.5 Points + Rebounds + Assists",
];
const positions: RecapPosition[] = [];
let seed = 67;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 1; i < 61; i++) {
  const date = new Date(Date.parse(today + "T16:00:00Z") - i * 86400000)
    .toISOString()
    .slice(0, 10);
  if ([3, 12, 23, 29, 36, 49].includes(i)) continue;
  for (let j = 0; j < 2 + (i % 3); j++) {
    const n = rnd(),
      outcome = n < 0.56 ? "WIN" : n < 0.97 ? "LOSS" : "PUSH";
    positions.push({
      date,
      sport: "NBA",
      verified: true,
      outcome,
      units: 1,
      profitUnits: outcome === "WIN" ? 0.91 : outcome === "LOSS" ? -1 : 0,
      selection: selections[positions.length % selections.length]!,
    });
  }
}
const cap: RecapData = {
  userId: "sample",
  name: names[0],
  handle: "northlinelab",
  today,
  avatarUrl: null,
  positions,
  career: computeCapperStats(positions),
  hasLegacy: false,
  careerBySport: [],
  placements: [
    {
      category: "roi",
      window: "30d",
      sport: "ALL",
      rank: 7,
      pool: 112,
      value: 22.4,
      settled: 48,
      record: { w: 30, l: 17, p: 1 },
      units: 18.52,
      roi: 22.4,
      winPct: 63.8,
    },
    {
      category: "winPct",
      window: "all",
      sport: "NBA",
      rank: 14,
      pool: 86,
      value: 58.1,
      settled: 212,
      record: { w: 119, l: 86, p: 7 },
      units: 24.1,
      roi: 11.2,
      winPct: 58.1,
    },
  ],
};
const rows: AdminRecapRow[] = names.map((name, i) => ({
  rank: i + 1,
  name,
  handle: "@" + name.replaceAll(" ", "").toLowerCase(),
  record: {
    w: [49, 41, 47, 39, 33, 40, 29, 33, 28, 25][i],
    l: [33, 29, 35, 29, 26, 32, 24, 28, 25, 23][i],
    p: i % 3,
  },
  units: [12.36, 9.85, 8.75, 7.18, 6.43, 5.32, 4.66, 3.23, 2.72, 1.1][i],
  roi: [15.1, 14.1, 10.7, 10.6, 10.9, 7.4, 8.8, 5.3, 5.1, 2.3][i],
  verified: true,
  resultsVerified: true,
}));
const honors = [
  "All Sports",
  "NFL",
  "NBA",
  "College Football",
  "NHL",
  "College Basketball",
].map((categoryLabel, i) => ({
  categoryLabel,
  resultsVerified: true,
  handle: rows[[2, 0, 4, 1, 6, 8][i]].handle,
  units: [15.4, 12.12, 10.58, 8.41, 7.27, 6.23][i],
  roi: 10 - i,
}));
const data = { today, rows, honors, honorsPeriodLabel: "November 2026" };

for (const format of ADMIN_RECAP_FORMATS) {
  for (const span of ["28", "56"] as const) {
    const options = {
      ...defaultRecapOptions(today),
      sport: "NBA",
      kind: "calendar" as const,
      calendarSpan: span,
      format,
    };
    const result = await renderRecapServer(cap, options, "NBA", offline);
    await writeFile(
      join(output, "calendar-" + span + "d-" + format + ".png"),
      result.png,
    );
  }
  {
    const options = {
      ...defaultRecapOptions(today),
      kind: "rank" as const,
      format,
    };
    const result = await renderRecapServer(cap, options, "NBA", offline);
    await writeFile(join(output, "rank-" + format + ".png"), result.png);
  }
  for (const kind of ["performance", "calendar", "picks"] as const) {
    const options = {
      ...defaultRecapOptions(today),
      sport: "NBA",
      kind,
      format,
      // A full table, so the sample shows the tightest rows each size draws.
      picks: RECAP_PICK_LIMIT[format],
    };
    const result = await renderRecapServer(cap, options, "NBA", offline);
    // Only the performance card sits on artwork; the other two draw flat.
    if (kind === "performance" && result.artworkFallback)
      throw Error("Missing basketball artwork");
    await writeFile(join(output, kind + "-" + format + ".png"), result.png);
  }
  for (const kind of ["leaderboard", "podium", "honors"] as const) {
    const options = { ...defaultAdminRecapOptions(), kind, format };
    for (let index = 0; index < (kind === "podium" ? 3 : 1); index++) {
      const id = kind === "podium" ? kind + "-" + (index + 1) : kind;
      const result = await renderAdminRecapServer(
        { data, options, sportLabel: "All Sports", podiumIndex: index },
        offline,
      );
      await writeFile(join(output, id + "-" + format + ".png"), result.png);
    }
  }
}
console.log("Rendered 33 sample PNGs in " + output);
