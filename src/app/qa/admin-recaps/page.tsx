import { notFound } from "next/navigation";

import { AppHeader } from "@/components/app-header";
import {
  AdminRecapStudio,
  type AdminRecapStudioData,
} from "@/components/scl/admin-recap-studio";
import {
  LEADERBOARD_RECAP_ROWS,
  defaultAdminRecapOptions,
  type AdminHonorRow,
  type AdminRecapRow,
} from "@/lib/admin-recaps";
import { etYmd } from "@/lib/et-day";

/** Development-only fixture. No auth bypass or real capper data; production always 404s. */
export default async function AdminRecapsQaPage({
  searchParams,
}: {
  searchParams: Promise<{ logo?: string; kind?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { logo, kind } = await searchParams;

  const rows: AdminRecapRow[] = Array.from(
    { length: LEADERBOARD_RECAP_ROWS },
    (_, i) => ({
      rank: i + 1,
      name: `QA Capper ${i + 1}`,
      handle: `@qa-capper-${i + 1}`,
      ...(logo === "present"
        ? { avatarUrl: "/assets/scl/share-card.png" }
        : logo === "broken"
          ? { avatarUrl: "/assets/scl/missing-qa-logo.png" }
          : {}),
      record: { w: 40 - i * 2, l: 20 + i, p: i % 3 },
      units: Number((42.5 - i * 4.1).toFixed(2)),
      roi: Number((18.4 - i * 1.7).toFixed(1)),
      verified: true,
    }),
  );

  const honors: AdminHonorRow[] = [
    "All Sports",
    "NFL",
    "NBA",
    "MLB",
    "College Football",
    "College Basketball",
  ].map((categoryLabel, i) => ({
    categoryLabel,
    handle: `@qa-honor-${i + 1}`,
    units: Number((31.2 - i * 3.4).toFixed(2)),
    roi: Number((22.6 - i * 2.2).toFixed(1)),
  }));

  const data: AdminRecapStudioData = {
    // Anchored to the real clock so the fixture cannot age out of its scope.
    today: etYmd(new Date()),
    rows,
    honors,
    honorsPeriodLabel: "QA Month 2026",
    honorsPeriods: [{ key: "2026-11", label: "QA Month 2026" }],
    failed: false,
  };

  const base = defaultAdminRecapOptions();
  const options =
    kind === "podium" || kind === "honors"
      ? { ...base, kind: kind as "podium" | "honors" }
      : base;

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader
        area="Admin"
        nav={[{ href: "/qa/admin-recaps", label: "QA" }]}
      />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <h1 className="scl-display mb-6 text-3xl font-bold tracking-wide uppercase">
          Admin recaps QA
        </h1>
        <AdminRecapStudio
          initial={data}
          initialOptions={options}
          initialPositiveOnly={false}
          liveBoard={false}
        />
      </main>
    </div>
  );
}
