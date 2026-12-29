import "server-only";
import { bareHandle } from "@/lib/identity";
import { getCapperProfileByUserId } from "@/lib/queries/profile";
import {
  getCapperPlays,
  getCapperParlays,
  getCapperLegacyRecords,
  mergeRecordEntries,
} from "@/lib/queries/plays";
import { computeCapperStats, computeStatsBySport } from "@/lib/stats";
import {
  filterPlaysAfterLegacySnapshot,
  mergeCareerSportRecords,
} from "@/lib/legacy-sport-records";
import { parlayReportingSport } from "@/lib/parlay-sport";
import { recapDay, type RecapData } from "@/lib/recaps";
import { buildRecapPositions } from "@/lib/recap-positions";
import { getRankPlacements } from "@/lib/queries/rank-card";
import { RANK_CARD_MIN_PICKS } from "@/lib/rank-card";

/** Called only after the capper layout/session gate. Only this user's aggregates leave the server. */
export async function getRecapData(userId: string): Promise<RecapData> {
  const [profile, plays, parlays, legacy] = await Promise.all([
    getCapperProfileByUserId(userId),
    getCapperPlays(userId),
    getCapperParlays(userId),
    getCapperLegacyRecords(userId),
  ]);
  const entries = mergeRecordEntries(plays, parlays);
  const positions = buildRecapPositions(entries);
  const sportPositions = filterPlaysAfterLegacySnapshot(
    entries.map((e) => ({
      sport: e.kind === "parlay" ? parlayReportingSport(e.legs) : e.sport,
      outcome: e.outcome,
      units: e.units,
      profitUnits: e.profitUnits,
      createdAt: e.createdAt,
    })),
    legacy.capturedAt,
  );
  const careerBySport = mergeCareerSportRecords({
    legacyBySport: legacy.bySport,
    allBaseline: legacy.capturedAt ? null : legacy.baseline,
    sclBySport: computeStatsBySport(sportPositions),
  }).map((row) => ({
    sport: row.sport,
    stats: computeCapperStats([], {
      wins: row.wins,
      losses: row.losses,
      pushes: row.pushes,
      units: row.units,
      stakedUnits: row.unitsRisked,
    }),
  }));
  // Only sports the capper could actually place in are worth a board read:
  // below the floor the placement is unpublishable whatever the rank. This
  // is what keeps the rank lookup to a handful of cached queries rather
  // than one per sport on the platform.
  const rankableSports = careerBySport
    .filter((row) => row.stats.settled >= RANK_CARD_MIN_PICKS)
    .map((row) => row.sport);
  // Leaderboard rows use CapperProfile.id. The account id only scopes the private reads.
  const placements = profile
    ? (await getRankPlacements(profile.id, rankableSports)).placements
    : [];
  // Match the live profile after a rename, including on exported graphics.
  const handle = bareHandle(profile?.user.username) ?? "";
  return {
    userId,
    name: handle || "SCL capper",
    handle,
    avatarUrl: profile?.avatarUrl ?? null,
    today: recapDay(new Date()),
    positions,
    career: computeCapperStats(entries, legacy.baseline),
    careerBySport,
    hasLegacy: !!legacy.baseline || legacy.bySport.length > 0,
    placements,
  };
}
