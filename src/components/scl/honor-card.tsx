import Link from "next/link";

import type { HonorAward } from "@/lib/honors";
import { HonorGlyph } from "@/components/scl/honor-icons";

/** Dense leaderboard chip: award mark + board abbreviation. */
export function HonorChip({ award }: { award: HonorAward }) {
  return (
    <Link
      href={`/honors/${award.id}`}
      prefetch={false}
      title={award.name}
      aria-label={award.name}
      className="focus-visible:ring-ring text-foreground scl-data inline-flex min-h-11 items-center gap-1.5 rounded-md text-[0.7rem] font-bold whitespace-nowrap tabular-nums hover:underline focus-visible:ring-2 focus-visible:outline-none"
    >
      <HonorGlyph award={award} className="text-sm" />
      {award.abbreviation}
    </Link>
  );
}

/** At most `max` chips; the rest collapse into a link to the Trophy Case. */
export function HonorChips({
  awards,
  handle,
  max = 2,
}: {
  awards: HonorAward[];
  handle: string;
  max?: number;
}) {
  const shown = awards.slice(0, max);
  const hidden = awards.length - shown.length;
  return (
    <div className="flex items-center gap-1">
      {shown.map((award) => (
        <HonorChip key={award.id} award={award} />
      ))}
      {hidden > 0 ? (
        <Link
          href={`/cappers/${handle}#trophy-case`}
          prefetch={false}
          aria-label={`${hidden} more SCL Honors awards`}
          className="text-muted-foreground hover:text-foreground scl-data inline-flex min-h-11 min-w-11 items-center justify-center text-[0.65rem] font-bold tabular-nums"
        >
          +{hidden}
        </Link>
      ) : null}
    </div>
  );
}
