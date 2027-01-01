import type { Outcome } from "@prisma/client";
import { isVerifiedTier, type VerificationTier } from "@/lib/verification";
import { slateDateForParlay, slateDateForPlay } from "@/lib/pick-slate";
import { parlayReportingSport } from "@/lib/parlay-sport";
import { selectionWithMarket } from "@/lib/pick-identity";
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
    | {
        kind: "play";
        sport: string;
        eventStartsAt: Date | null;
        selection: string;
        market: string;
      }
    | { kind: "parlay"; legs: { sport: string; eventStartsAt: Date | null }[] }
  );
/**
 * What the pick log calls this position.
 *
 * A play reads as the capper wrote it, with a prop's stat spelled out, so
 * "Over 21.5" never appears without saying 21.5 of what. A parlay is one
 * position of record rather than its legs, and naming every leg would not
 * fit a row, so it is named by its shape.
 */
function positionSelection(entry: RecapSourcePosition): string {
  if (entry.kind === "parlay") return entry.legs.length + "-leg parlay";
  return selectionWithMarket(entry).trim() || entry.market.trim() || "Pick";
}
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
        selection: positionSelection(entry),
      },
    ];
  });
}
