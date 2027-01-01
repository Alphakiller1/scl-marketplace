"use client";

import { Fragment, useEffect, useState } from "react";
import { ChevronDown, Clock3, CalendarDays, Search } from "lucide-react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { BookMark } from "@/components/scl/book-mark";
import { DayToggle } from "@/components/scl/day-toggle";
import type { MarketMode } from "@/lib/market-kind";
import {
  EventDetail,
  MarketModeToggle,
  type OddsPick,
} from "@/components/scl/odds-assist";
import { LeagueMark } from "@/components/scl/league-mark";
import { SkeletonCard } from "@/components/scl/states";
import { PickMarks } from "@/components/scl/pick-marks";
import { bookLabel, bookShort } from "@/lib/books";
import {
  categoryCounts,
  filterGamePickerEvents,
  ODDS_BOARD_REQUEST_TIMEOUT_MS,
  preGameEvents,
  ODDS_BOARD_SPORTS,
  railBooks,
} from "@/lib/game-picker";
import { loadOddsSlate } from "@/lib/odds-slate-client";
import {
  etTimeLabel,
  filterBySlateDay,
  slateDateLabel,
  slateGroupKey,
  slateGroupLabel,
  type SlateDay,
} from "@/lib/slate";
import { pickTeam } from "@/lib/pick-team";
import { cn } from "@/lib/utils";
import type { OddsEvent, OddsSelection } from "@/lib/odds-board";

export type { OddsPick };

type EventDetailData =
  | { status: "ready"; selections: OddsSelection[] }
  | { status: "error" };

type SlateState = {
  events: OddsEvent[];
  configured: boolean;
  failed?: boolean;
  warning?: string;
  stale?: boolean;
};

const EMPTY_SLATE_RETRY_MS = 15_000;
const SLATE_BACKGROUND_REFRESH_MS = 60_000;

/**
 * Shared game browser for straight + parlay (M4 PR-3).
 * Multi-sport slate · day toggle · search · category pills · Best + five-book rail ·
 * TeamMark rows · Request coverage · expands existing EventDetail.
 * Book tabs filter the cached US payload — they do not call The Odds API.
 */
export function GamePicker({
  onPick,
  selectedKeys,
  onRequestCoverage,
  className,
}: {
  onPick: (pick: OddsPick) => void;
  selectedKeys?: Set<string>;
  /** Interest only — must not create a pick. */
  onRequestCoverage?: (ctx: {
    search: string;
    category: string;
    day: SlateDay;
  }) => void;
  className?: string;
}) {
  const [slate, setSlate] = useState<SlateState | null>(null);
  const [loading, setLoading] = useState(true);
  const [dayChoice, setDayChoice] = useState<SlateDay | null>(null);
  const [category, setCategory] = useState<string>("all");
  const [mode, setMode] = useState<MarketMode>("game");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, EventDetailData>>({});
  const [coverageSent, setCoverageSent] = useState(false);
  /** null = Best among the five pick-form books. */
  const [bookChoice, setBookChoice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const requestSlate = (forceRefresh = false) => {
      loadOddsSlate(fetch, forceRefresh)
        .then((data) => {
          if (cancelled) return;
          setSlate({
            events: data.events,
            configured: data.configured,
            warning: data.meta?.warning,
            stale: data.meta?.stale,
            failed:
              data.events.length === 0 &&
              data.meta?.warning === "circuit_break",
          });
          if (data.configured && data.events.length === 0) {
            retryTimer = setTimeout(
              () => requestSlate(true),
              EMPTY_SLATE_RETRY_MS,
            );
          }
        })
        .catch((error: unknown) => {
          console.warn("[odds-board] slate request failed", {
            reason: error instanceof Error ? error.name : "unknown",
          });
          if (!cancelled) {
            setSlate({
              events: [],
              configured: true,
              failed: true,
            });
            retryTimer = setTimeout(
              () => requestSlate(true),
              EMPTY_SLATE_RETRY_MS,
            );
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };

    requestSlate();
    const refreshInterval = setInterval(
      () => requestSlate(true),
      SLATE_BACKGROUND_REFRESH_MS,
    );
    return () => {
      cancelled = true;
      clearInterval(refreshInterval);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  // Pre-game only, everywhere. Day defaults, counts, cards, and the expanded
  // matchup all read from this list so a started game is never selectable.
  const events = preGameEvents(slate?.events ?? []);
  const todayEvents = filterBySlateDay(events, "today");
  const upcomingEvents = filterBySlateDay(events, "upcoming");
  const day: SlateDay =
    dayChoice ?? (todayEvents.length ? "today" : "upcoming");
  const counts = categoryCounts(events);
  const visible = filterGamePickerEvents(events, {
    day,
    category,
    search,
  });

  const openEvent = openId
    ? (events.find((e) => e.id === openId) ?? null)
    : null;

  useEffect(() => {
    if (!openEvent) return;
    if (openEvent.id in detail) return;
    let cancelled = false;
    fetch(
      `/api/odds/event?sport=${encodeURIComponent(openEvent.sport)}&eventId=${encodeURIComponent(openEvent.id)}`,
      { signal: AbortSignal.timeout(ODDS_BOARD_REQUEST_TIMEOUT_MS) },
    )
      .then((r) => {
        if (!r.ok) throw new Error(`Odds detail request failed: ${r.status}`);
        return r.json();
      })
      .then((d) => {
        if (cancelled) return;
        setDetail((prev) => ({
          ...prev,
          [openEvent.id]: {
            status: "ready",
            selections: Array.isArray(d.selections)
              ? (d.selections as OddsSelection[])
              : [],
          },
        }));
      })
      .catch((error: unknown) => {
        console.warn("[odds-board] event detail request failed", {
          sport: openEvent.sport,
          reason: error instanceof Error ? error.name : "unknown",
        });
        if (!cancelled) {
          setDetail((prev) => ({
            ...prev,
            [openEvent.id]: { status: "error" },
          }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [openEvent, detail]);

  function requestCoverage() {
    const ctx = { search, category, day };
    onRequestCoverage?.(ctx);
    setCoverageSent(true);
    toast.message("Coverage requested", {
      description:
        "We logged your interest — this does not create a pick. Board lines stay the only verified path.",
    });
  }

  function openMatchup(eventId: string) {
    setOpenId(eventId);
  }

  function closeMatchup() {
    setOpenId(null);
  }

  const categoryPills: { key: string; label: string; count: number }[] = [
    { key: "all", label: "All", count: counts.all },
    ...ODDS_BOARD_SPORTS.map((s) => ({
      key: s.key,
      label: s.label,
      count: counts.bySport[s.key] ?? 0,
    })),
  ].filter((pill) => pill.key === "all" || pill.count > 0);

  return (
    <section
      aria-label="Market board"
      className={cn(
        "bg-card border-border min-w-0 rounded-[14px] border",
        className,
      )}
    >
      <div className="grid min-w-0 grid-cols-1 gap-2 p-2.5 sm:gap-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <DayToggle
            day={day}
            todayCount={todayEvents.length}
            upcomingCount={upcomingEvents.length}
            loading={loading}
            onChange={(d) => {
              setDayChoice(d);
              setOpenId(null);
            }}
          />

          <BookMenu activeBook={bookChoice} onChange={setBookChoice} />
        </div>
        <label className="relative block">
          <span className="sr-only">Search teams, leagues, or matchups</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[color:var(--scl-muted-data)]"
            aria-hidden
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search teams or matchups"
            className="border-input dark:bg-input/30 focus-visible:border-ring focus-visible:ring-ring/50 h-11 w-full rounded-lg border bg-transparent py-2 pr-3 pl-10 text-base shadow-xs focus-visible:ring-[3px] focus-visible:outline-none lg:text-sm"
          />
        </label>

        <div
          className="flex min-w-0 flex-wrap gap-1 sm:gap-1.5"
          role="group"
          aria-label="Filter by sport"
        >
          {categoryPills.map((p) => {
            const active = category === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setCategory(p.key);
                  setOpenId(null);
                }}
                aria-pressed={active}
                aria-label={p.label + " · " + p.count + " games"}
                className={cn(
                  "flex min-h-11 min-w-11 flex-auto items-center justify-center gap-1 rounded-[10px] border px-1 text-xs font-semibold sm:flex-none sm:px-3 sm:text-sm",
                  active
                    ? "border-[color:var(--scl-blue)] bg-[color:var(--scl-blue)] text-[color:var(--scl-blue-ink)]"
                    : "border-[color:var(--scl-line)] bg-[color:var(--scl-ink-800)] text-[color:var(--scl-muted-data)]",
                )}
              >
                {p.key !== "all" && <LeagueMark leagueKey={p.key} size="sm" />}
                {p.label}
                <span className="scl-data hidden text-xs sm:inline">
                  {p.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="bg-card sticky top-16 z-10 px-2.5 pb-2.5 sm:px-4">
        <MarketModeToggle mode={mode} onChange={setMode} />
      </div>
      {/*
        The second half of this notice used to promise "every price is checked
        live again before your pick is recorded". That stopped being true when
        the final odds check was removed — `preparePlayLine` states outright that
        submission does not call the odds provider or re-price the line. The
        stale-slate warning itself is still honest and still earns its place, so
        only the claim the product no longer honours is gone.

        Copy is locked to the owner-facing wording. The documented call times
        by sport live in `docs/ODDS_API_SCHEDULE.md`.
      */}
      {slate?.stale && events.length > 0 ? (
        <p
          className="bg-surface-2 border-border flex items-center gap-2 border-t px-3 py-2 text-sm"
          role="status"
        >
          <Clock3 className="size-4 shrink-0" aria-hidden />
          Showing odds from the last API call. Prices may have moved.
        </p>
      ) : null}

      {loading ? (
        <SkeletonCard />
      ) : visible.length ? (
        <>
          <div className="bg-background/50 border-border text-muted-foreground flex flex-wrap items-center justify-between gap-1 border-y px-3 py-2.5 text-sm sm:px-4">
            <span className="flex items-center gap-2">
              <CalendarDays className="size-4" aria-hidden />
              {slateDateLabel(day)}
            </span>
            <span aria-live="polite">
              <span className="scl-data">{visible.length}</span>{" "}
              {visible.length === 1 ? "game" : "games"}
            </span>
          </div>
          <ul
            aria-label="Games"
            className="divide-border divide-y lg:max-h-[40rem] lg:scroll-pt-24 lg:[scrollbar-gutter:stable] lg:overflow-y-auto"
          >
            {visible.map((e, index) => {
              const open = openId === e.id;
              // Upcoming spans up to two weeks, so a flat list gives no sense of
              // which day a game belongs to. Today needs no headings: every row
              // is the same date.
              const heading =
                day === "upcoming" &&
                (index === 0 ||
                  slateGroupKey(e.commenceTime) !==
                    slateGroupKey(visible[index - 1]!.commenceTime))
                  ? slateGroupLabel(e.commenceTime)
                  : null;
              return (
                <Fragment key={e.id}>
                  {heading ? (
                    <li className="bg-surface-2 text-muted-foreground px-3 py-2 text-sm font-semibold">
                      {heading}
                    </li>
                  ) : null}
                  <li className="min-w-0">
                    <GameRow
                      event={e}
                      open={open}
                      triggerId={`market-event-${e.id}`}
                      onToggle={() =>
                        open ? closeMatchup() : openMatchup(e.id)
                      }
                    />
                    {open ? (
                      <EventDetail
                        mode={mode}
                        event={e}
                        detail={detail[e.id]}
                        onPick={onPick}
                        selectedKeys={selectedKeys}
                        activeBook={bookChoice}
                      />
                    ) : null}
                  </li>
                </Fragment>
              );
            })}
          </ul>
        </>
      ) : (
        <div
          role="status"
          className="border-border space-y-2 border-y px-4 py-6 text-center text-sm"
        >
          {slate?.failed ? (
            <>
              <p>Couldn&apos;t load the games.</p>
              <button
                type="button"
                className="scl-link min-h-11 px-3"
                onClick={() => window.location.reload()}
              >
                Reload board
              </button>
            </>
          ) : slate?.configured === false ? (
            <p>Prices are unavailable right now. Try again later.</p>
          ) : search.trim() || category !== "all" ? (
            <>
              <p>No games match these filters.</p>
              <button
                className="scl-link min-h-11 px-3"
                type="button"
                onClick={() => {
                  setSearch("");
                  setCategory("all");
                  setOpenId(null);
                }}
              >
                Clear filters
              </button>
            </>
          ) : (
            <>
              <p>No games for this day.</p>
              {day === "today" && upcomingEvents.length > 0 ? (
                <button
                  type="button"
                  className="scl-link min-h-11 px-3"
                  onClick={() => {
                    setDayChoice("upcoming");
                    setOpenId(null);
                  }}
                >
                  View upcoming games
                </button>
              ) : (
                <p>Try another date or check back closer to game time.</p>
              )}
            </>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={requestCoverage}
        disabled={coverageSent}
        className="flex min-h-11 w-full items-center justify-center rounded-b-[14px] border-t border-dashed border-[color:var(--scl-line)] bg-[color:var(--scl-ink-800)] px-3 text-sm font-medium text-[color:var(--scl-muted-data)] transition-colors hover:bg-[color:var(--scl-ink-700)] disabled:opacity-60"
      >
        {coverageSent
          ? "Coverage request recorded"
          : "Request coverage — tell us what's missing"}
      </button>
    </section>
  );
}

function BookMenu({
  activeBook,
  onChange,
}: {
  activeBook: string | null;
  onChange: (book: string | null) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={
          "Odds source: " + (activeBook ? bookLabel(activeBook) : "Best price")
        }
        className="bg-surface-2 border-border flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-[10px] border px-2 text-sm font-semibold sm:gap-2 sm:px-3"
      >
        <span className="text-muted-foreground hidden sm:inline">Source</span>
        {activeBook ? bookShort(activeBook) : "Best"}
        <ChevronDown className="size-4" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 max-w-[90vw]">
        <DropdownMenuRadioGroup
          aria-label="Odds source books"
          value={activeBook ?? "best"}
          onValueChange={(key) => onChange(key === "best" ? null : key)}
        >
          <DropdownMenuRadioItem closeOnClick className="min-h-11" value="best">
            Best price
          </DropdownMenuRadioItem>
          {railBooks().map((book) => (
            <DropdownMenuRadioItem
              closeOnClick
              className="min-h-11"
              key={book}
              value={book}
            >
              <BookMark bookKey={book} size={20} />
              {bookLabel(book)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <p className="text-muted-foreground border-border border-t p-2 text-sm">
          Best is the most favorable price among MGM, Caesars, DraftKings,
          FanDuel and Fanatics. If your book has no price, we show Best with the
          source.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function GameRow({
  event,
  open,
  triggerId,
  onToggle,
}: {
  event: OddsEvent;
  open: boolean;
  triggerId?: string;
  onToggle: () => void;
}) {
  const away = pickTeam(event.away, event.sport);
  const home = pickTeam(event.home, event.sport);
  const timeLabel = etTimeLabel(event.commenceTime);

  return (
    <button
      id={triggerId}
      type="button"
      onClick={onToggle}
      className="hover:bg-surface-2/60 flex min-h-[3.75rem] w-full items-center gap-2 px-2.5 py-2 text-left motion-safe:transition-colors sm:min-h-[4.25rem] sm:gap-3 sm:px-4"
      aria-expanded={open}
      aria-label={`${event.away} at ${event.home}, ${timeLabel} ET, ${event.sport}`}
    >
      <PickMarks
        sport={event.sport}
        eventLabel={`${event.away} @ ${event.home}`}
        large
        teamsOnly
      />
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2">
        <span className="scl-display block text-lg leading-tight font-semibold [overflow-wrap:anywhere] sm:text-xl">
          {away.shortName}{" "}
          <span className="text-[color:var(--scl-muted-data)]">@</span>{" "}
          {home.shortName}
        </span>
        <span className="scl-data text-muted-foreground text-xs sm:text-sm">
          {timeLabel} ET
        </span>
      </span>
      <LeagueMark leagueKey={event.sport} size="sm" />
      <ChevronDown
        className={cn(
          "text-muted-foreground size-4 shrink-0 motion-safe:transition-transform",
          open && "rotate-180",
        )}
        aria-hidden
      />
    </button>
  );
}
