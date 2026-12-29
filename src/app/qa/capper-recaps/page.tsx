import { notFound } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { CAPPER_NAV } from "@/lib/capper-navigation";
import { RecapStudio } from "@/components/scl/recap-studio";
import { computeCapperStats } from "@/lib/stats";
import { recapDay, type RecapData, type RecapPosition } from "@/lib/recaps";

const QA_SELECTIONS = [
  "Boston Celtics -3.5",
  "Jayson Tatum Over 27.5 Points",
  "3-leg parlay",
  "Kansas City Chiefs ML",
  "Under 221.5",
  "Anthony Edwards Over 6.5 Rebounds + Assists",
  "Philadelphia Eagles +2.5",
  "Shai Gilgeous-Alexander Over 32.5 Points + Rebounds + Assists",
] as const;

/** Development-only fixture. No auth bypass or real capper data; production always 404s. */
export default async function RecapsQaPage({
  searchParams,
}: {
  searchParams: Promise<{ logo?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { logo } = await searchParams;
  // Anchored to the real clock so the fixture cannot age into an empty board.
  const today = recapDay(new Date());
  const positions: RecapPosition[] = Array.from({ length: 180 }, (_, i) => {
    const d = new Date(`${today}T18:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1 - Math.floor(i / 3));
    const outcome = i % 5 === 0 ? "PUSH" : i % 3 === 0 ? "LOSS" : "WIN";
    return {
      date: d.toISOString().slice(0, 10),
      sport: i % 2 ? "NBA" : "NFL",
      outcome,
      verified: true,
      units: 1,
      profitUnits: outcome === "PUSH" ? 0 : outcome === "LOSS" ? -1 : 0.91,
      // Long and short selections together, so the pick log's column clip
      // and its one-size-per-table rule both get exercised here.
      selection: QA_SELECTIONS[i % QA_SELECTIONS.length]!,
    };
  });
  const data: RecapData = {
    userId: "qa-recaps-only",
    name: "QA sample capper",
    handle: "qa-sample",
    avatarUrl:
      logo === "present"
        ? "/assets/scl/share-card.png"
        : logo === "broken"
          ? "/assets/scl/missing-qa-logo.png"
          : null,
    today,
    positions,
    career: computeCapperStats(positions),
    careerBySport: ["NFL", "NBA"].map((sport) => ({
      sport,
      stats: computeCapperStats(positions.filter((p) => p.sport === sport)),
    })),
    hasLegacy: false,
    placements: [],
  };
  return (
    <>
      <AppHeader area="Capper" nav={CAPPER_NAV} />
      <main className="mx-auto w-full max-w-6xl space-y-4 px-4 py-6 sm:px-6">
        <p className="border-border bg-card rounded-xl border p-4 text-sm">
          Development QA fixture — synthetic results, not a real capper account.
        </p>
        <RecapStudio data={data} />
      </main>
    </>
  );
}
