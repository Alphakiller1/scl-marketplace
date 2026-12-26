"use client";

import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { slateDateLabel, type SlateDay } from "@/lib/slate";

const DAY_LABEL: Record<SlateDay, string> = {
  today: "Today",
  upcoming: "Upcoming",
};

/**
 * Today / Upcoming slate switch — SEGMENTED CONTROL recipe (blue = navigation).
 *
 * "Upcoming" replaced "Tomorrow" so a capper can log a game several days out.
 * The label is a range rather than a single date, and the list behind it is
 * grouped by day, so the button says what it will actually show.
 */
export function DayToggle({
  day,
  todayCount,
  upcomingCount,
  loading,
  onChange,
}: {
  day: SlateDay;
  todayCount: number;
  upcomingCount: number;
  loading?: boolean;
  onChange: (day: SlateDay) => void;
}) {
  const counts: Record<SlateDay, number> = {
    today: todayCount,
    upcoming: upcomingCount,
  };
  const now = new Date();
  const dateLabel: Record<SlateDay, string> = {
    today: slateDateLabel("today", now),
    upcoming: slateDateLabel("upcoming", now),
  };

  return (
    <div className="flex flex-wrap gap-0.5">
      {(["today", "upcoming"] as const).map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => onChange(d)}
          disabled={loading}
          aria-pressed={day === d}
          className={cn(
            "relative min-h-11 min-w-11 rounded-[10px] px-2 text-sm font-semibold motion-safe:transition-colors sm:px-4",
            day === d
              ? "bg-[color:var(--scl-blue)] text-[color:var(--scl-blue-ink)] shadow-[inset_0_0_0_1px_var(--scl-blue-deep)]"
              : "text-[color:var(--scl-muted-data)] hover:text-[color:var(--scl-text)]",
            loading && "opacity-60",
          )}
        >
          {DAY_LABEL[d]}
          {!loading && <span className="sr-only"> {dateLabel[d]}</span>}
          {!loading && (
            <span className="scl-data ml-1 text-xs">{counts[d]}</span>
          )}
          {loading && d === day ? (
            <Loader2
              className="absolute top-2 right-2 size-3.5 text-[color:var(--scl-muted-data)] motion-safe:animate-spin"
              aria-hidden
            />
          ) : null}
        </button>
      ))}
    </div>
  );
}
