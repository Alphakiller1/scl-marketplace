import type { Outcome } from "@prisma/client";
import { isVerifiedTier, type VerificationTier } from "@/lib/verification";
import { slateDateForParlay, slateDateForPlay } from "@/lib/pick-slate";
import { parlayReportingSport } from "@/lib/parlay-sport";
import { recapDay, type RecapPosition } from "@/lib/recaps";

type PositionBase = {
  outcome: Outcome;
  verificationTier: VerificationTier;
  units: number;
  profitUnits: number | null;
  createdAt: Date;
};
type RecapSourcePosition = PositionBase &
  (
    | { kind: "play"; sport: string; eventStartsAt: Date | null }
    | { kind: "parlay"; legs: { sport: string; eventStartsAt: Date | null }[] }
  );
/** The caller passes whole positions (never parlay legs as separate rows). */
export function buildRecapPositions(
  entries: RecapSourcePosition[],
): RecapPosition[] {
  return entries.flatMap((entry) => {
    if (
      entry.outcome !== "WIN" &&
      entry.outcome !== "LOSS" &&
      entry.outcome !== "PUSH"
    )
      return [];
    if (entry.profitUnits === null) return [];
    const slate =
      entry.kind === "parlay"
        ? slateDateForParlay(
            entry.legs.map((leg) => leg.eventStartsAt),
            entry.createdAt,
          )
        : slateDateForPlay(entry.eventStartsAt, entry.createdAt);
    return [
      {
        date: recapDay(slate),
        sport:
          entry.kind === "parlay"
            ? parlayReportingSport(entry.legs)
            : entry.sport,
        outcome: entry.outcome,
        verified: isVerifiedTier(entry.verificationTier),
        units: entry.units,
        profitUnits: entry.profitUnits,
      },
    ];
  });
}
