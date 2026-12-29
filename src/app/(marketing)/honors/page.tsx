import { SclLogo } from "@/components/scl-logo";
import { HonorsSpotlight } from "@/components/scl/honors-spotlight";
import { HonorAccolade } from "@/components/scl/honor-accolade";
import {
  ANNUAL_MINIMUM,
  CROSS_SPORTS_MINIMUM,
  honorsCriteria,
  honorsRules,
  pastAnnualHonors,
} from "@/lib/honors";
import { HonorGlyph } from "@/components/scl/honor-icons";
import { getAllHonors, getFeaturedHonors } from "@/lib/queries/honors";
import { getHonorsContent } from "@/lib/queries/honors-content";

export const metadata = {
  alternates: { canonical: "/honors" },
  title: "SCL Honors",
  description: "SCL award winners, qualification rules, and criteria.",
};
export const revalidate = 300;

export default async function HonorsPage() {
  const [featured, all, content] = await Promise.all([
    getFeaturedHonors(),
    getAllHonors(),
    getHonorsContent(),
  ]);
  const pastAnnual = pastAnnualHonors(all, featured.annual);
  return (
    <div className="mx-auto max-w-[1400px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <header className="scl-masthead">
        <p className="scl-eyebrow">
          <SclLogo className="mr-1 inline-block size-7 align-middle" />
          Verified achievement
        </p>
        <h1 className="scl-page-title">{content.title}</h1>
        <p className="text-muted-foreground mt-3 text-sm leading-relaxed whitespace-pre-line sm:text-base">
          {content.body}
        </p>
      </header>
      <HonorsSpotlight featured={featured} />
      <section aria-labelledby="honors-rules-title" className="max-w-3xl">
        <h2 id="honors-rules-title" className="scl-display text-xl font-bold">
          Rules and criteria
        </h2>
        <div className="mt-3 space-y-5">
          {honorsRules().map((group) => (
            <div key={group.heading}>
              <h3 className="text-sm font-semibold">{group.heading}</h3>
              <ul className="text-muted-foreground mt-1.5 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                {group.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
      <section aria-labelledby="honors-criteria-title" className="max-w-3xl">
        <h2
          id="honors-criteria-title"
          className="scl-display text-xl font-bold"
        >
          Pick volume minimums
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          Settled picks required to be eligible. Annual awards require{" "}
          <span className="scl-data">{ANNUAL_MINIMUM}</span> across all sports;
          Cross Sport Parlay Allstar requires{" "}
          <span className="scl-data">{CROSS_SPORTS_MINIMUM}</span> Cross-Sports
          parlays in the month.
        </p>
        <div
          role="region"
          aria-label="Pick volume minimums table"
          tabIndex={0}
          className="focus-visible:ring-ring border-border mt-3 overflow-x-auto rounded-xl border focus-visible:ring-2 focus-visible:outline-none"
        >
          <table className="w-full min-w-[28rem] border-collapse text-sm">
            <caption className="sr-only">
              Minimum settled picks by sport for Season and Monthly awards
            </caption>
            <thead>
              <tr className="bg-surface-2 text-muted-foreground border-border border-b text-xs font-semibold uppercase">
                <th scope="col" className="px-3 py-2 text-left">
                  Sport
                </th>
                <th scope="col" className="px-3 py-2 text-left">
                  Season
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Season minimum
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Monthly minimum
                </th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {honorsCriteria().map((row) => (
                <tr key={row.sport}>
                  <th scope="row" className="px-3 py-2 text-left font-semibold">
                    <span className="inline-flex items-center gap-2">
                      <HonorGlyph
                        award={{
                          sport: row.sport,
                          sportLabel: row.label,
                          metric: "units",
                        }}
                        className="text-base"
                      />
                      {row.label}
                    </span>
                  </th>
                  <td className="text-muted-foreground px-3 py-2">
                    {row.season}
                  </td>
                  <td className="scl-data px-3 py-2 text-right tabular-nums">
                    {row.seasonMinimum}
                  </td>
                  <td className="scl-data px-3 py-2 text-right tabular-nums">
                    {row.monthlyMinimum}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {pastAnnual.length ? (
        <section aria-labelledby="honors-past-title" className="space-y-4">
          <h2 id="honors-past-title" className="scl-display text-xl font-bold">
            Past annual winners
          </h2>
          <p className="text-muted-foreground max-w-3xl text-sm">
            The permanent archive below stays focused on SCL&apos;s annual
            champions. Season and monthly awards remain in each winner&apos;s
            Trophy Case.
          </p>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {pastAnnual.map((award) => (
              <li key={award.id} className="min-w-0">
                <HonorAccolade
                  award={award}
                  href={`/honors/${award.id}`}
                  sizes="(min-width: 1280px) 260px, (min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
