import { Clock3, ShieldCheck } from "lucide-react";
import { BettingTitle } from "@/components/scl/betting-title";
import { BookMark } from "@/components/scl/book-mark";
import { PickMarks } from "@/components/scl/pick-marks";
import { bookLabel, isBookKey, bookShort } from "@/lib/books";
import { asDate, formatOdds, formatUnits } from "@/lib/format";
import { americanToDecimal } from "@/lib/odds";
import type { SlipSelection } from "@/lib/slip";
import {
  isVerifiedTier,
  submissionReceiptCopy,
  type ParlayReceipt,
  type StraightReceipt,
} from "@/lib/verification";

const timeET = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export type LegPreview = Pick<
  SlipSelection,
  "sport" | "eventLabel" | "selection" | "book"
>;

/** Keep confirmation-specific copy, issue states and actions off public tickets. */
export function PickReceiptTicket({
  receipt: r,
  legs = [],
  compact = false,
}: {
  receipt: StraightReceipt | ParlayReceipt;
  legs?: LegPreview[];
  compact?: boolean;
}) {
  const copy = submissionReceiptCopy(r);
  const parlay = r.kind === "parlay";
  const odds = parlay ? r.combinedOddsAmerican : r.oddsAmerican;
  const profit =
    r.toWinUnits ??
    (r.units == null ? null : r.units * (americanToDecimal(odds) - 1));
  const start = asDate(r.eventStartsAt);
  const captured = asDate(r.capturedAt);
  const note = parlay ? r.moveNotes?.join(" · ") : r.moveNote;
  const mixed =
    parlay && new Set(legs.map((l) => l.book).filter(Boolean)).size > 1;
  const pregame = parlay ? r.allLoggedPreGame : r.loggedPreGame;
  return (
    <article className="scl-proof-paper relative space-y-3 rounded-[var(--scl-radius-receipt)] p-4 text-sm [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
          {!parlay && r.sport && (
            <PickMarks sport={r.sport} eventLabel={r.eventLabel} />
          )}
          {parlay ? "Parlay" : [r.sport, r.market].filter(Boolean).join(" · ")}
        </div>
        {copy.tone === "verified" ? (
          <span className="scl-display inline-flex items-center gap-1 rounded border-2 border-current px-2 py-1 font-bold text-[color:var(--pink)]">
            <ShieldCheck aria-hidden className="size-4" />
            Odds verified
          </span>
        ) : (
          <span className="text-xs font-semibold">
            {parlay && r.verifiedLegCount > 0
              ? copy.statusLine
              : "Self-reported"}
          </span>
        )}
      </header>
      <div>
        <BettingTitle
          as="h2"
          className="scl-display text-2xl leading-tight font-bold"
          text={parlay ? `${r.legCount}-leg parlay` : r.selection}
        />
        {!parlay && r.eventLabel && <p>{r.eventLabel}</p>}
        {start && (
          <p className="scl-data mt-1 text-xs">
            {parlay && "First game · "}
            {timeET.format(start)} ET
          </p>
        )}
      </div>
      {parlay && (
        <ol className="divide-y">
          {r.tiers.map((tier, i) => {
            const leg = legs[i];
            if (
              !leg &&
              (r.verifiedLegCount === 0 || r.verifiedLegCount === r.legCount)
            )
              return null;
            return (
              <li
                className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 text-xs"
                key={i}
              >
                {leg && (
                  <PickMarks sport={leg.sport} eventLabel={leg.eventLabel} />
                )}
                <div className="min-w-0 flex-1">
                  <BettingTitle
                    text={leg?.selection ?? `Leg ${i + 1}`}
                    className="font-semibold"
                  />
                  {leg?.book && <span> · {bookShort(leg.book)}</span>}
                  {leg?.eventLabel && <p>{leg.eventLabel}</p>}
                </div>
                {copy.tone !== "verified" && (
                  <span>
                    {isVerifiedTier(tier) ? "Odds verified" : "Self-reported"}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <dl className="relative flex flex-wrap justify-between gap-2 border-y border-dashed py-3 before:absolute before:-top-2 before:-left-6 before:size-4 before:rounded-full before:bg-[var(--scl-ink-900)] after:absolute after:-top-2 after:-right-6 after:size-4 after:rounded-full after:bg-[var(--scl-ink-900)]">
        {[
          ["Odds", formatOdds(odds)],
          ["Units", r.units == null ? "—" : formatUnits(r.units, true, false)],
          ["Potential profit", profit == null ? "—" : formatUnits(profit)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-semibold">{label}</dt>
            <dd className="scl-data text-lg font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-semibold">
          {r.book && isBookKey(r.book) && (
            <BookMark bookKey={r.book} size={16} />
          )}
          {r.book
            ? bookLabel(r.book)
            : mixed
              ? "Mixed books"
              : "Source unknown"}
        </span>
        {captured && (
          <span className="scl-data">
            {pregame ? "Pre-game" : "Logged"} · {timeET.format(captured)} ET
          </span>
        )}
      </div>
      {note && <p className="text-sm">{note}</p>}
      <div className="border-t border-dashed pt-2">
        <p className="flex items-center gap-1.5 font-semibold">
          <Clock3 aria-hidden className="size-4" />
          Result pending
        </p>
        {!compact && <p className="text-sm">{copy.gradingLine}.</p>}
      </div>
    </article>
  );
}
