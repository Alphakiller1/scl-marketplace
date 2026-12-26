"use client";

import { Check } from "lucide-react";

import { BettingTitle } from "@/components/scl/betting-title";
import { TeamMark } from "@/components/scl/team-mark";
import type { TeamIdentity } from "@/lib/teams";
import { PlayerHeadshot } from "@/components/scl/player-headshot";
import { bookShort } from "@/lib/books";
import { cn } from "@/lib/utils";
import { formatOdds } from "@/lib/format";
import { isExtremeAmericanOdds } from "@/lib/odds-board";
import { extractPlayerName, type HeadshotLeague } from "@/lib/player-headshots";

/**
 * v2 odds chip — single row: label + odds.
 * SELECTED = pink fill, pink-ink, ring + ✓ prefix.
 * Tapping a selected chip takes the line back off the slip.
 * Missing odds → honest em-dash, not pickable.
 * Extreme American prices (≥+900 / ≤−2000) get a quiet review mark + source context.
 */
export function MarketChip({
  label,
  oddsAmerican,
  book,
  league,
  team,
  playerProp,
  fallback,
  selected,
  disabled,
  onClick,
  className,
}: {
  label: string;
  /** American price, or null when no book has a line. */
  oddsAmerican: number | null;
  /** Odds API bookmaker key — shown as a mono short tag when present. */
  book?: string;
  /** Player-prop league hint so a named player shows a real headshot. */
  league?: HeadshotLeague;
  team?: TeamIdentity;
  playerProp?: boolean;
  fallback?: boolean;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const missing = oddsAmerican === null;
  const propPlayer = playerProp !== false && extractPlayerName(label);
  const extreme =
    !missing && typeof oddsAmerican === "number"
      ? isExtremeAmericanOdds(oddsAmerican)
      : false;
  const bookTag = book && !missing ? bookShort(book) : null;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || missing}
      data-price=""
      aria-pressed={selected}
      title={
        extreme
          ? "Extreme price — flagged for operator review (still selectable)"
          : undefined
      }
      className={cn(
        "group flex min-h-12 w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-[10px] border px-2.5 py-1.5 text-left motion-safe:transition-colors",
        selected
          ? "scl-fill-brand shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--scl-pink-ink)_55%,transparent)]"
          : "border-[color:var(--scl-line)] bg-[color:var(--scl-ink-700)] hover:border-[color:var(--scl-blue)] hover:bg-[color:var(--scl-ink-600)] hover:shadow-[var(--scl-shadow-card)]",
        missing &&
          "text-muted-foreground cursor-default hover:border-[color:var(--scl-line)] hover:bg-[color:var(--scl-ink-700)] hover:shadow-none",
        className,
      )}
    >
      {selected && <Check className="size-4 shrink-0" aria-hidden />}
      {team && (
        <TeamMark
          team={team}
          size="sm"
          className="rounded-none dark:drop-shadow-[0_0_1px_var(--foreground)]"
        />
      )}
      {propPlayer && (
        <PlayerHeadshot
          selection={label}
          league={league}
          size={22}
          className="shrink-0"
        />
      )}
      <BettingTitle
        text={label}
        className="min-w-0 flex-[1_1_6rem] text-sm font-semibold [overflow-wrap:anywhere] sm:text-base @max-[14rem]/markets:basis-full"
      />
      <span className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-2 text-xs font-medium">
        {extreme && <span>Review</span>}
        {bookTag && (
          <span className="scl-data">
            {fallback && "Best · "}
            {bookTag}
          </span>
        )}
        <span className="scl-data min-w-[3.25rem] text-right text-base font-bold">
          {missing ? (
            <>
              <span aria-hidden>—</span>
              <span className="sr-only">Unavailable</span>
            </>
          ) : (
            formatOdds(oddsAmerican)
          )}
        </span>
      </span>
    </button>
  );
}
