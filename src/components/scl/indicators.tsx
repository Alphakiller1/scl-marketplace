import { Flame, Snowflake } from "lucide-react";

import { cn } from "@/lib/utils";
import type { FormResult } from "@/lib/mock";
import { hasSignal } from "@/lib/sample";

/** Rank movement vs previous period. Honest — when no snapshot (delta 0). */
export function RankMovementIndicator({
  delta,
  className,
}: {
  delta: number;
  className?: string;
}) {
  if (delta === 0)
    return (
      <span
        className={cn(
          "text-muted-foreground inline-flex items-center text-xs tabular-nums",
          className,
        )}
        aria-label="No rank change recorded"
      >
        —
      </span>
    );
  const up = delta > 0;
  return (
    <span
      className={cn(
        "scl-data inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums motion-safe:animate-[scl-rank-delta_240ms_ease-out]",
        up ? "text-pos" : "text-neg",
        className,
      )}
      aria-label={`${up ? "Up" : "Down"} ${Math.abs(delta)} ${Math.abs(delta) === 1 ? "place" : "places"}`}
    >
      <span aria-hidden>{up ? "↑" : "↓"}</span>
      {Math.abs(delta)}
    </span>
  );
}

/** Recent form as compact W/L/P pills — most recent on the right. */
export function RecentFormStrip({
  form,
  className,
}: {
  form: FormResult[];
  className?: string;
}) {
  if (!form.length) return null;

  const tone: Record<FormResult, string> = {
    W: "bg-card border border-pos/40 text-pos",
    L: "bg-card border border-neg/40 text-neg",
    P: "bg-surface-3 text-muted-foreground",
  };
  const label: Record<FormResult, string> = {
    W: "Win",
    L: "Loss",
    P: "Push",
  };

  return (
    <div
      className={cn("flex items-center gap-1", className)}
      role="list"
      aria-label={`Recent form, ${form.length} results, oldest to newest`}
    >
      {form.map((r, i) => (
        <span
          key={i}
          role="listitem"
          aria-label={`${label[r]}${i === form.length - 1 ? ", most recent" : ""}`}
          className={cn(
            "flex size-5 items-center justify-center rounded-full text-[0.65rem] font-bold",
            tone[r],
          )}
        >
          <span aria-hidden>{r}</span>
        </span>
      ))}
    </div>
  );
}

/** Win/loss streak chip. Suppressed when graded sample is provisional. */
export function StreakChip({
  streak,
  gradedCount,
  className,
}: {
  streak: number;
  /** When set and below signal threshold, hide hot/cold streak badges. */
  gradedCount?: number;
  className?: string;
}) {
  if (gradedCount != null && !hasSignal(gradedCount)) return null;
  if (streak === 0) return null;
  const hot = streak > 0;
  return (
    <span
      className={cn(
        "scl-data inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
        hot ? "bg-pos/15 text-pos" : "bg-neg/15 text-neg",
        className,
      )}
    >
      {hot ? (
        <Flame className="size-3" aria-hidden />
      ) : (
        <Snowflake className="size-3" aria-hidden />
      )}
      {Math.abs(streak)}
      {hot ? "W" : "L"}
    </span>
  );
}
