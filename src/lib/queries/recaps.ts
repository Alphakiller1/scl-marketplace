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
  };
}
