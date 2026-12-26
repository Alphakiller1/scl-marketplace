"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  NotebookPen,
  ReceiptText,
  X,
} from "lucide-react";

import { BettingTitle } from "@/components/scl/betting-title";
import { BookMark } from "@/components/scl/book-mark";
import { PickMarks } from "@/components/scl/pick-marks";
import { SlipConflictPrompt } from "@/components/scl/slip-conflict-prompt";
import { SlipModeToggle } from "@/components/scl/slip-mode-toggle";
import { useSlipStore } from "@/components/scl/slip-store";
import { StakeInput } from "@/components/scl/stake-input";
import { StakeQuickChips } from "@/components/scl/stake-quick-chips";

import { Button } from "@/components/ui/button";

import { formatOdds } from "@/lib/format";
import {
  americanToDecimal,
  combineDecimalOdds,
  decimalToAmerican,
} from "@/lib/odds";
import { bookShort, isBookKey } from "@/lib/books";
import { pickTeam } from "@/lib/pick-team";
import { cn } from "@/lib/utils";

/**
 * Unified sportsbook-style bet slip (M5 PR-3 / PR-4).
 * Singles: per-row units + bulk createPlays. Parlay: one stake + combined odds.
 *
 * Package attribution is deliberately absent: picks are no longer assigned to
 * an offer at entry, and every pick counts toward the capper's whole record
 * until the capper opt-in flow exists. The server still accepts `packageIds`,
 * so restoring this is a UI change alone.
 */
export function BetSlip({
  onSubmit,
  submitting,
  className,
}: {
  onSubmit: () => void;
  submitting?: boolean;
  className?: string;
}) {
  const {
    mode,
    selections,
    parlayUnits,
    parlayIsSupermax,
    pendingConflict,
    internalConflicts,
    setMode,
    setParlayUnits,
    setParlaySupermax,
    setSelectionUnits,
    setSelectionNotes,
    setSelectionNotesPublic,
    setSelectionSupermax,
    removeSelection,
    resolveConflictReplace,
    resolveConflictCancel,
  } = useSlipStore();

  const singlesToWin = selections.reduce((sum, s) => {
    if (!(Math.abs(s.oddsAmerican) >= 100) || s.units <= 0) return sum;
    return sum + s.units * (americanToDecimal(s.oddsAmerican) - 1);
  }, 0);
  const singlesStake = selections.reduce((sum, s) => sum + (s.units || 0), 0);

  const priced = selections
    .map((s) => s.oddsAmerican)
    .filter((n) => Math.abs(n) >= 100);
  const combinedAmerican =
    priced.length >= 2
      ? decimalToAmerican(combineDecimalOdds(priced.map(americanToDecimal)))
      : null;
  const parlayToWin =
    combinedAmerican != null && parlayUnits > 0
      ? parlayUnits * (americanToDecimal(combinedAmerican) - 1)
      : null;

  const parlayBlockedByConflicts =
    mode === "parlay" && internalConflicts.length > 0;
  const parlayNeedLegs = mode === "parlay" && selections.length < 2;
  const singlesEmpty = mode === "singles" && selections.length === 0;
  const canSubmitSingles = mode === "singles" && selections.length >= 1;
  const canSubmitParlay =
    mode === "parlay" &&
    selections.length >= 2 &&
    !parlayBlockedByConflicts &&
    !pendingConflict;

  const submitDisabled =
    submitting ||
    (mode === "singles" && !canSubmitSingles) ||
    (mode === "parlay" && !canSubmitParlay);

  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    // A keyboard can shrink the list after focus has already scrolled the
    // input into view. Scroll just the list so the footer stays in place.
    const observer = new ResizeObserver(() => {
      const field = document.activeElement;
      if (
        !(field instanceof HTMLElement) ||
        !body.contains(field) ||
        !field.matches("input, textarea")
      )
        return;
      const bounds = body.getBoundingClientRect();
      const rect = field.getBoundingClientRect();
      if (rect.bottom > bounds.bottom || rect.top < bounds.top) {
        body.scrollTop +=
          rect.top -
          bounds.top -
          Math.max(0, (bounds.height - rect.height) / 2);
      }
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (pendingConflict && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [pendingConflict]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const parlay = mode === "parlay";
  const batch = !parlay && selections.length > 1;
  const submitLabel = submitting
    ? "Logging…"
    : parlay
      ? "Log parlay"
      : batch
        ? "Log picks"
        : "Log pick";
  const risk = parlay ? parlayUnits : singlesStake;
  const profit = parlay ? parlayToWin : singlesToWin;
  const count = selections.length;
  const gateReason = singlesEmpty
    ? "Choose a price to add your first pick."
    : parlayNeedLegs
      ? "Choose at least two legs or switch to Singles."
      : parlayBlockedByConflicts
        ? "Remove conflicting legs before logging this parlay."
        : null;
  return (
    <section
      aria-label="Pick slip"
      className={cn(
        "bg-card text-card-foreground flex min-h-0 flex-col overflow-y-auto px-4 [overflow-wrap:anywhere] lg:max-h-[calc(100dvh-6rem)] lg:rounded-2xl lg:border lg:shadow-sm",
        className,
      )}
    >
      <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 pr-10 lg:pr-0">
        <ReceiptText
          aria-hidden
          className="size-5 text-[color:var(--scl-pink-text)]"
        />
        <h2 className="scl-display text-2xl font-bold">Pick slip</h2>
        {count > 0 && (
          <span className="bg-surface-2 text-muted-foreground rounded-md px-2 py-1 text-xs font-semibold">
            <span className="scl-data">{count}</span> {parlay ? "leg" : "pick"}
            {count === 1 ? "" : "s"}
          </span>
        )}
      </div>
      <div
        ref={bodyRef}
        className="min-h-24 [scrollbar-width:thin] overflow-y-auto overscroll-contain"
      >
        <SlipModeToggle mode={mode} onChange={setMode} />
        {!count ? (
          <p className="text-muted-foreground py-4 text-sm">{gateReason}</p>
        ) : null}
        {pendingConflict ? (
          <SlipConflictPrompt
            message={pendingConflict.conflict.message}
            incomingLabel={`${pendingConflict.pick.selection} · ${formatOdds(pendingConflict.pick.oddsAmerican)}`}
            onCancel={resolveConflictCancel}
            onReplace={resolveConflictReplace}
          />
        ) : null}

        {internalConflicts.length > 0 ? (
          <div
            role="status"
            className="rounded-lg border border-[color:var(--scl-line)] bg-[color:var(--scl-ink-800)] p-3 text-sm"
          >
            <p className="text-foreground font-semibold">
              Conflicting parlay legs
            </p>
            <p className="text-muted-foreground mt-1">
              {internalConflicts[0]?.message} Remove one of the conflicting legs
              below.
            </p>
          </div>
        ) : null}

        <ul className="divide-y">
          {selections.map((s) => {
            const open = expanded === s.id;
            const matchup = s.eventLabel
              ?.split(" @ ")
              .map((n) => pickTeam(n, s.sport).shortName)
              .join(" @ ");
            const book = s.book ? bookShort(s.book) : "Source unknown";
            const info = (
              <>
                <span className="flex items-center gap-1">
                  <BettingTitle
                    text={s.selection}
                    className="text-base leading-tight font-bold"
                  />
                  {batch && (
                    <ChevronDown
                      aria-hidden
                      className={cn("size-4 shrink-0", open && "rotate-180")}
                    />
                  )}
                </span>
                <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <PickMarks sport={s.sport} eventLabel={s.eventLabel} />
                  <span title={s.eventLabel}>
                    {batch || parlay
                      ? (matchup ?? s.sport)
                      : (s.eventLabel ?? s.sport)}
                    {parlay && (
                      <>
                        {" "}
                        · {book} · {s.market}
                      </>
                    )}
                  </span>
                </span>
                {!parlay && (
                  <span className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-xs font-medium">
                    {s.book && isBookKey(s.book) && (
                      <BookMark bookKey={s.book} size={16} />
                    )}
                    {book} · {s.market}
                    <span className="scl-data text-foreground text-sm font-bold">
                      {formatOdds(s.oddsAmerican)}
                    </span>
                  </span>
                )}
              </>
            );
            const units = (
              <UnitField
                id={`units-${s.id}`}
                label={`Units for ${s.selection}${s.eventLabel ? " · " + s.eventLabel : ""}`}
                value={s.units}
                disabled={s.isSupermax}
                onChange={(n) => setSelectionUnits(s.id, n)}
                compact={batch}
              />
            );
            return (
              <li key={s.id} className={parlay ? "py-1" : "py-2"}>
                <div className="flex items-center gap-1">
                  {batch ? (
                    <button
                      type="button"
                      className="min-h-11 min-w-0 flex-1 space-y-0.5 rounded-md text-left"
                      aria-expanded={open}
                      onClick={() => setExpanded(open ? null : s.id)}
                    >
                      <span className="sr-only">Pick details for </span>
                      {info}
                    </button>
                  ) : (
                    <div className="min-w-0 flex-1 space-y-0.5">{info}</div>
                  )}
                  {parlay && (
                    <span className="scl-data text-sm font-bold">
                      {formatOdds(s.oddsAmerican)}
                    </span>
                  )}
                  {batch && units}
                  <button
                    type="button"
                    aria-label={`Remove ${s.selection}${s.eventLabel ? " · " + s.eventLabel : ""}`}
                    onClick={() => removeSelection(s.id)}
                    className="text-muted-foreground hover:bg-surface-2 hover:text-foreground -mr-2 grid size-11 shrink-0 place-items-center rounded-lg"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
                {!parlay && (!batch || open) && (
                  <div className="mt-2 space-y-2 border-t pt-2">
                    {batch ? (
                      <div className="flex justify-between text-sm">
                        Potential profit{" "}
                        <span className="scl-data">
                          {s.units > 0 && Math.abs(s.oddsAmerican) >= 100
                            ? `+${(s.units * (americanToDecimal(s.oddsAmerican) - 1)).toFixed(2)}U`
                            : "—"}
                        </span>
                      </div>
                    ) : (
                      units
                    )}
                    <UnitOptions
                      value={s.units}
                      supermax={s.isSupermax}
                      onChange={(n) => setSelectionUnits(s.id, n)}
                      onSupermax={(v) => setSelectionSupermax(s.id, v)}
                    />
                    <details className="group/notes border-t">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold">
                        <NotebookPen className="size-4" aria-hidden />
                        {s.notes ? "Edit analysis" : "Add analysis"}
                        <span className="sr-only"> for {s.selection}</span>
                        <span className="text-muted-foreground text-xs">
                          {s.notes
                            ? s.notesPublic
                              ? "Public"
                              : "Private"
                            : "Optional"}
                        </span>
                        <ChevronDown
                          aria-hidden
                          className="ml-auto size-4 group-open/notes:rotate-180"
                        />
                      </summary>
                      <div className="pb-3">
                        <label htmlFor={`analysis-${s.id}`} className="sr-only">
                          Analysis for {s.selection}
                        </label>
                        <textarea
                          id={`analysis-${s.id}`}
                          value={s.notes}
                          onChange={(event) =>
                            setSelectionNotes(s.id, event.target.value)
                          }
                          placeholder="Why this pick?"
                          maxLength={1000}
                          rows={3}
                          className="border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring min-h-20 w-full resize-y rounded-md border px-3 py-2 text-base focus-visible:ring-2 focus-visible:outline-none lg:text-sm"
                        />
                        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={s.notesPublic}
                            onChange={(event) =>
                              setSelectionNotesPublic(
                                s.id,
                                event.target.checked,
                              )
                            }
                            className="size-4 rounded border-[color:var(--scl-line)]"
                          />
                          Show analysis on the public pick card
                        </label>
                        <p className="text-muted-foreground text-xs">
                          Analysis locks when the pick is graded.
                        </p>
                      </div>
                    </details>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {batch && (
          <p className="text-muted-foreground border-t py-2 text-xs">
            Open a pick for quick units, Supermax and analysis.
          </p>
        )}
        {parlay && count > 0 && (
          <div className="space-y-2 border-t py-2">
            {combinedAmerican !== null && (
              <div className="flex justify-between text-sm font-semibold">
                <span>
                  Combined odds
                  {new Set(selections.map((s) => s.book).filter(Boolean)).size >
                    1 && (
                    <span className="text-muted-foreground text-xs">
                      {" "}
                      · Mixed books
                    </span>
                  )}
                </span>
                <span className="scl-data text-base font-bold text-[color:var(--scl-pink-text)]">
                  {formatOdds(combinedAmerican)}
                </span>
              </div>
            )}
            <UnitField
              id="parlay-units"
              label="Parlay units"
              value={parlayUnits}
              disabled={parlayIsSupermax}
              onChange={setParlayUnits}
            />
            <UnitOptions
              value={parlayUnits}
              supermax={parlayIsSupermax}
              onChange={setParlayUnits}
              onSupermax={setParlaySupermax}
            />
          </div>
        )}
      </div>
      {count > 0 && (
        <footer className="shrink-0 space-y-2 border-t py-3 text-sm">
          {gateReason && (
            <p role="status" className="text-muted-foreground">
              {gateReason}
            </p>
          )}
          <div className="text-muted-foreground flex flex-wrap justify-between gap-x-2">
            <span>
              Total risk{" "}
              <strong className="scl-data text-foreground">
                {risk.toFixed(2).replace(/\.00$/, "")}U
              </strong>
            </span>
            <span>
              Potential profit{" "}
              <strong className="scl-data text-foreground">
                {profit && profit > 0 ? `+${profit.toFixed(2)}U` : "—"}
              </strong>
            </span>
          </div>
          <Button
            type="button"
            onClick={onSubmit}
            disabled={submitDisabled}
            aria-busy={submitting}
            className="scl-cta-brand scl-pick-action h-auto min-h-12 w-full"
          >
            {submitLabel}
            <ArrowRight aria-hidden />
          </Button>
        </footer>
      )}
    </section>
  );
}

type Units = { value: number; onChange: (n: number) => void };
function UnitField({
  id,
  label,
  value,
  onChange,
  disabled,
  compact,
}: Units & {
  id: string;
  label: string;
  disabled: boolean;
  compact?: boolean;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm font-semibold">
      {!compact && "Units"}
      <span className="relative">
        <StakeInput
          id={id}
          aria-label={label}
          value={value}
          disabled={disabled}
          onValueChange={onChange}
          className={cn(
            "scl-data h-11 rounded-lg pr-5 pl-2 text-base md:text-base",
            compact ? "w-[4.75rem]" : "w-28",
          )}
        />
        <span
          className="scl-data text-muted-foreground pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs"
          aria-hidden
        >
          U
        </span>
      </span>
    </label>
  );
}

function UnitOptions({
  value,
  supermax,
  onChange,
  onSupermax,
}: Units & { supermax: boolean; onSupermax: (v: boolean) => void }) {
  return (
    <div>
      {!supermax && <StakeQuickChips value={value} onChange={onChange} />}
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          className="accent-blue size-4"
          checked={supermax}
          onChange={(e) => onSupermax(e.target.checked)}
        />
        Daily Supermax <span className="scl-data">20U</span>
      </label>
      <p className="text-muted-foreground text-xs">
        <span className="scl-data">0.01–10</span> units, or one{" "}
        <span className="scl-data">20U</span> Supermax per day.
      </p>
    </div>
  );
}
