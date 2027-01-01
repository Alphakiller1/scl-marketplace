"use client";

import { UNIT_QUICK_CHIPS } from "@/lib/constants";
import { cn } from "@/lib/utils";

/**
 * Owner-approved quick values beside the standard stake input.
 * Parent owns value + to-win recompute via setValue / controlled state.
 */
export function StakeQuickChips({
  value,
  onChange,
  className,
}: {
  value?: number | null;
  onChange: (units: number) => void;
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-wrap gap-1.5", className)}
      role="group"
      aria-label="Quick units"
    >
      {UNIT_QUICK_CHIPS.map((u) => {
        const active = value === u;
        return (
          <button
            key={u}
            type="button"
            onClick={() => onChange(u)}
            aria-pressed={active}
            className={cn(
              "scl-data min-h-11 min-w-11 flex-1 rounded-[10px] border px-1 text-sm leading-none font-semibold tabular-nums motion-safe:transition-colors",
              active
                ? "border-blue bg-surface-2 text-foreground ring-blue ring-1"
                : "border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            {u}U
          </button>
        );
      })}
    </div>
  );
}
