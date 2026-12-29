import assert from "node:assert/strict";
import test from "node:test";
import { cache } from "react";
import * as board from "./leaderboard";
import * as rank from "./rank-card";
import * as stats from "./stats";
import * as sports from "./legacy-sport-records";
import * as identity from "./identity";
import * as parlay from "./parlay-sport";
import * as recaps from "./recaps";
import * as positions from "./recap-positions";
import { loadTestModule } from "./test-support/load-module";
import type * as query from "./queries/recaps";
import type * as ranking from "./queries/rank-card";
import type * as profiles from "./queries/profile";

test("recap studio resolves the session user to the profile on the board", async () => {
  let reads = 0;
  const profilesQuery = loadTestModule<typeof profiles>(
    "src/lib/queries/profile.ts",
    {
      "server-only": {},
      "@/lib/queries/policies": {
        getCurrentTermsVersion: async () => "bundle",
      },
      "@/lib/prisma": {
        prisma: {
          capperProfile: {
            findUnique: async ({
              where,
              select,
            }: {
              where: { userId: string };
              select: { id?: boolean };
            }) =>
              where.userId === "user"
                ? {
                    id: select.id ? "profile" : undefined,
                    user: { username: "fixture" },
                  }
                : null,
          },
        },
      },
    },
  );
  const rankingQuery = loadTestModule<typeof ranking>(
    "src/lib/queries/rank-card.ts",
    {
      "server-only": {},
      react: { cache },
      "@/lib/leaderboard": board,
      "@/lib/rank-card": rank,
      "@/lib/queries/leaderboard": {
        getLeaderboardResult: async ({
          minPicks,
          window,
        }: {
          minPicks: number;
          window: string;
        }) => {
          reads++;
          assert.equal(minPicks, 10);
          return {
            failed: false,
            cappers:
              window === "7d"
                ? [
                    {
                      id: "profile",
                      name: "fixture",
                      settledPicks: 10,
                      units: 4,
                      roi: 40,
                      winPct: 70,
                      record: { w: 7, l: 3, p: 0 },
                    },
                  ]
                : [],
          };
        },
      },
    },
  );
  const { getRecapData } = loadTestModule<typeof query>(
    "src/lib/queries/recaps.ts",
    {
      "server-only": {},
      "@/lib/identity": identity,
      "@/lib/queries/profile": profilesQuery,
      "@/lib/queries/plays": {
        getCapperPlays: async () => [],
        getCapperParlays: async () => [],
        getCapperLegacyRecords: async () => ({
          baseline: null,
          bySport: [],
          capturedAt: null,
        }),
        mergeRecordEntries: () => [],
      },
      "@/lib/stats": stats,
      "@/lib/legacy-sport-records": sports,
      "@/lib/parlay-sport": parlay,
      "@/lib/recaps": recaps,
      "@/lib/recap-positions": positions,
      "@/lib/queries/rank-card": rankingQuery,
      "@/lib/rank-card": rank,
    },
  );
  const data = await getRecapData("user");
  assert.equal(data.userId, "user");
  assert.equal(data.placements?.length, 3);
  assert.ok(
    data.placements?.every(
      (p) => p.rank === 1 && p.settled === 10 && p.window === "7d",
    ),
  );
  const before = reads;
  const missing = await getRecapData("unknown");
  assert.equal(missing.placements?.length, 0);
  assert.equal(reads, before);
});
