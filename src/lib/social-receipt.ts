import type { Outcome, Play } from "@prisma/client";
import { bookLabel } from "@/lib/books";
import { SCL_PUBLIC_DOMAIN } from "@/lib/brand";
import { formatOdds, formatUnits } from "@/lib/format";
import { formatHandle } from "@/lib/identity";
import { profitUnitsForOutcome } from "@/lib/odds";
import { matchupLabel, selectionWithMarket } from "@/lib/pick-identity";

type Leg = Pick<
  Play,
  | "sport"
  | "league"
  | "market"
  | "selection"
  | "side"
  | "oddsAmerican"
  | "eventLabel"
  | "homeTeam"
  | "awayTeam"
  | "eventStartsAt"
  | "book"
>;
export type SocialReceipt = {
  name: string;
  handle: string;
  avatarUrl: string | null;
  today: string;
  createdAt: Date;
  odds: number | null;
  units: number;
  profitUnits: number | null;
  outcome: Outcome;
  verified: boolean;
  legs: Leg[];
};

const date = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "America/New_York",
});

export function receiptDetails(r: SocialReceipt) {
  const pending = r.outcome === "PENDING";
  const result = pending
    ? r.odds == null
      ? null
      : profitUnitsForOutcome("WIN", r.odds, r.units)
    : r.profitUnits;
  const metrics = [
    { label: "ODDS", value: r.odds == null ? "—" : formatOdds(r.odds) },
    { label: "STAKE", value: formatUnits(r.units, true, false) },
    {
      label: pending ? "TO WIN" : "NET UNITS",
      value: result == null ? "—" : formatUnits(result, true, !pending),
      numeric: pending ? undefined : (result ?? undefined),
    },
  ];
  const title = r.legs.length === 1 ? "Single" : `${r.legs.length}-leg parlay`;
  const rows = r.legs.map((l) => ({
    ...l,
    title: selectionWithMarket(l),
    subtitle: [
      matchupLabel(l),
      l.eventStartsAt
        ? date.format(l.eventStartsAt)
        : "Logged " + date.format(r.createdAt),
    ]
      .filter(Boolean)
      .join(" · "),
    context: [l.league || l.sport, l.market].filter(Boolean).join(" · "),
  }));
  const books = [...new Set(r.legs.map((l) => l.book))];
  const book =
    books.length === 1 && books[0]
      ? bookLabel(books[0])
      : books.length > 1 && books.every(Boolean)
        ? "Mixed books"
        : "";
  const trust = r.verified ? "Odds verified" : "Recorded pick";
  const url =
    "https://" +
    SCL_PUBLIC_DOMAIN +
    (r.handle ? "/cappers/" + encodeURIComponent(r.handle) : "");
  const caption = [
    [formatHandle(r.handle), title, r.outcome].filter(Boolean).join(" · "),
    ...rows.map((row) =>
      [row.title, row.context, formatOdds(row.oddsAmerican), row.subtitle]
        .filter(Boolean)
        .join(" · "),
    ),
    metrics
      .slice(rows.length === 1 ? 1 : 0)
      .map((m) => m.label + " " + m.value)
      .join(" · "),
    trust + " on SCL",
    url,
  ].join("\n");
  return { pending, title, rows, book, trust, metrics, caption };
}

/** Balance the two slides of a long ticket so every leg stays legible. */
export function receiptSlides(count: number) {
  const pages = Math.ceil(count / 6);
  const size = Math.ceil(count / pages);
  return Array.from({ length: pages }, (_, i) => ({
    start: i * size,
    end: Math.min(count, (i + 1) * size),
  }));
}
