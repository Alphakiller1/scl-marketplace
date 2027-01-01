"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Download,
  Share2,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { EmptyState } from "@/components/scl/states";
import { SectionHeader } from "@/components/scl/section";
import { RecapLibrary } from "@/components/scl/recap-library";
import {
  RecapShareDialog,
  type RecapShare,
  type RecapShareTarget,
} from "@/components/scl/recap-share-dialog";
import { SPORTS } from "@/lib/constants";
import {
  RANK_CARD_MIN_PICKS,
  RANK_CARD_TOP_N,
  placementId,
  placementRankLabel,
  placementScopeLabel,
  sortPlacements,
} from "@/lib/rank-card";
import { sportLabel } from "@/lib/legacy-sport-records";
import {
  RECAP_CALENDAR_DAY_LIMIT,
  RECAP_CALENDAR_SPANS,
  RECAP_PERIODS,
  RECAP_PICK_LIMIT,
  RECAP_PICK_MINIMUM,
  recapPickCount,
  bestRecap,
  defaultRecapOptions,
  summarizeRecap,
  type RecapData,
  type RecapOptions,
  type RecapPeriod,
} from "@/lib/recaps";
import {
  RECAP_DIMENSIONS,
  resolveRecapFonts,
  renderRecap,
  recapCaption,
  canvasPng,
  downloadRecap,
} from "@/lib/recap-graphic";
import {
  readRecapSettings,
  recapExportName,
} from "@/lib/recap-export-settings";
import { saveRecapCapture } from "@/lib/recap-captures";

const KIND_OPTIONS = [
  { key: "performance", label: "Performance" },
  { key: "calendar", label: "Monthly calendar" },
  { key: "picks", label: "Pick log" },
  { key: "rank", label: "Leaderboard rank" },
] as const;

const rankLockedHint =
  `A rank card needs a top ${RANK_CARD_TOP_N} place in units, ROI or win rate ` +
  `on a board where you have at least ${RANK_CARD_MIN_PICKS} settled picks. ` +
  "Keep logging and it unlocks itself.";

const field =
  "border-input bg-background focus-visible:ring-ring min-h-11 w-full min-w-0 rounded-lg border px-3 py-2 text-base focus-visible:ring-2";
export function RecapStudio({ data }: { data: RecapData }) {
  const [options, setOptions] = useState(() => defaultRecapOptions(data.today)),
    [tab, setTab] = useState("studio"),
    [minimum, setMinimum] = useState(5),
    [bestNote, setBestNote] = useState(""),
    [rendered, setRendered] = useState({
      key: "",
      fallback: false,
      artworkFallback: false,
    }),
    [renderError, setRenderError] = useState(""),
    [customCaption, setCustomCaption] = useState<string | null>(null),
    [share, setShare] = useState<RecapShare | null>(null),
    [saving, setSaving] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  // Best standing first, so the studio opens on the strongest honest claim.
  const placements = useMemo(
    () => sortPlacements(data.placements),
    [data.placements],
  );
  const activePlacement =
    placements.find((p) => placementId(p) === options.placement) ??
    placements[0];
  const result = useMemo(() => {
    try {
      return { summary: summarizeRecap(data, options), error: "" };
    } catch (error) {
      return {
        summary: null,
        error: error instanceof Error ? error.message : "Invalid filters",
      };
    }
  }, [data, options]);
  const label =
      options.sport === "ALL" ? "All sports" : sportLabel(options.sport),
    summary = result.summary,
    key = JSON.stringify({
      options,
      identity: [data.userId, data.name, data.handle, data.avatarUrl],
      summary: summary && {
        stats: summary.stats,
        days: summary.days,
        picks: summary.picks,
        start: summary.start,
        end: summary.end,
        coverage: summary.coverage,
        independentlyVerified: summary.independentlyVerified,
      },
    }),
    ready = rendered.key === key && !!summary && !renderError;
  /*
   * What the pick log will actually draw. The count is the capper's ask,
   * but the format caps it - rows stop carrying below a legible size - and
   * the window caps it again when it holds fewer settled picks than that.
   * Saying so here is why the card never looks like it dropped rows.
   */
  const pickCeiling = RECAP_PICK_LIMIT[options.format],
    pickShown = summary ? summary.picks.length : 0,
    pickAsk = recapPickCount(options),
    pickNote =
      options.picks !== pickAsk
        ? `${options.format === "square" ? "Square" : options.format === "portrait" ? "Portrait" : "Story"} holds ${pickCeiling} picks, so this recap shows ${pickAsk}.`
        : pickShown < pickAsk
          ? `This timeframe has ${pickShown === 1 ? "1 settled pick" : `${pickShown} settled picks`} for ${label}, so the card shows ${pickShown === 1 ? "that one" : `all ${pickShown}`}.`
          : `Newest first, ${pickAsk} of ${pickCeiling} this size can hold.`;
  /*
   * What the calendar grid will actually cover. A span longer than the cap
   * keeps its most recent days rather than drawing cells too small to hold
   * a date above its units, and the capper is told before they export.
   */
  const spanDays =
    summary && options.kind === "calendar" ? summary.days.length : 0;
  const spanNote =
    options.calendarSpan === "month"
      ? "One cell per day of the chosen month."
      : spanDays === RECAP_CALENDAR_DAY_LIMIT
        ? `The grid covers ${RECAP_CALENDAR_DAY_LIMIT} days — the most it can hold and stay readable — ending ${summary?.end ?? "yesterday"}.`
        : `The grid covers ${spanDays} ${spanDays === 1 ? "day" : "days"}, up to ${RECAP_CALENDAR_DAY_LIMIT}.`;
  const generatedCaption = summary
      ? recapCaption(data, options, summary, label)
      : "",
    caption = customCaption ?? generatedCaption;
  const sportKeys = Array.from(
    new Set([
      ...SPORTS.map((s) => s.key),
      ...data.positions.map((p) => p.sport),
      ...data.careerBySport.map((s) => s.sport),
    ]),
  );
  function update(patch: Partial<RecapOptions>) {
    setOptions((o) => {
      const next = { ...o, ...patch };
      // Each size holds a different number of rows. Clamping here rather
      // than only at draw time keeps the number in the field and the
      // number on the card from disagreeing after a size change.
      return patch.format ? { ...next, picks: recapPickCount(next) } : next;
    });
    setBestNote("");
    if (Object.keys(patch).some((key) => key !== "format"))
      setCustomCaption(null);
  }
  useEffect(() => {
    if (!summary || tab !== "studio") return;
    let active = true;
    const fonts = resolveRecapFonts();
    const offscreen = document.createElement("canvas");
    renderRecap(offscreen, data, options, summary, label, fonts)
      .then(({ usedFallback, artworkFallback }) => {
        if (!active || !canvas.current) return;
        canvas.current.width = offscreen.width;
        canvas.current.height = offscreen.height;
        canvas.current.getContext("2d")?.drawImage(offscreen, 0, 0);
        setRendered({ key, fallback: usedFallback, artworkFallback });
        setRenderError("");
      })
      .catch(() => {
        if (active)
          setRenderError(
            "Could not render this recap. Try another selection or refresh the page.",
          );
      });
    return () => {
      active = false;
    };
  }, [data, options, summary, label, key, tab]);
  const filename = summary
    ? recapExportName(data.handle, options, summary)
    : "scl-recap.png";
  const settingsKey = `scl-recap-settings:v1:${data.userId}`;

  function saveSettings() {
    if (!summary) return;
    try {
      localStorage.setItem(settingsKey, JSON.stringify(options));
      toast.success("Recap settings saved on this device");
    } catch {
      toast.error("This browser could not save your recap settings.");
    }
  }

  function loadSettings() {
    try {
      const saved = readRecapSettings(
        localStorage.getItem(settingsKey),
        data.today,
      );
      if (!saved) {
        toast.info("No usable saved recap settings on this device.");
        return;
      }
      update(saved);
      toast.success("Recap settings loaded");
    } catch {
      toast.error("This browser could not load your recap settings.");
    }
  }
  async function download() {
    try {
      if (!ready || !canvas.current) return;
      downloadRecap(await canvasPng(canvas.current), filename);
      toast.success("Recap PNG downloaded");
    } catch {
      toast.error("Download failed. Please try again.");
    }
  }
  async function save() {
    if (!ready || !canvas.current || !summary) return;
    setSaving(true);
    try {
      await saveRecapCapture({
        id: crypto.randomUUID(),
        userId: data.userId,
        title: `${summary.title} · ${label}`,
        createdAt: new Date().toISOString(),
        caption,
        filename,
        png: await canvasPng(canvas.current),
      });
      toast.success("Capture saved on this device");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Capture failed");
    } finally {
      setSaving(false);
    }
  }
  async function prepare(target: RecapShareTarget) {
    try {
      if (!ready || !canvas.current) return;
      setShare({
        png: await canvasPng(canvas.current),
        caption,
        filename,
        target,
      });
    } catch {
      toast.error("Could not prepare the graphic.");
    }
  }
  function findBest(metric: "units" | "roi" | "winPct") {
    const best = bestRecap(data, options, metric, minimum);
    if (!best) {
      setBestNote(
        `No preset timeframe qualifies for this metric with ${minimum} settled picks for ${label}.`,
      );
      return;
    }
    setOptions((o) => ({ ...o, kind: "performance", period: best.period }));
    setCustomCaption(null);
    setBestNote(
      `${best.summary.title} has the best ${metric === "winPct" ? "win percentage" : metric} among preset timeframes with at least ${minimum} settled picks (${best.summary.stats.settled} picks).`,
    );
  }
  return (
    <div className="@container/main space-y-6">
      <div className="scl-masthead">
        <h1 className="scl-page-title">Social media recaps</h1>
        <p className="text-muted-foreground mt-2 text-base">
          Turn your SCL results into a performance card, a monthly calendar or a
          log of your recent picks.
        </p>
        {tab === "studio" && (
          <a
            className="scl-shortcut mt-3 inline-flex @min-[60rem]/main:hidden"
            href="#graphic-preview"
          >
            View graphic <ArrowDown className="size-4" aria-hidden />
          </a>
        )}
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setRendered({ key: "", fallback: false, artworkFallback: false });
          setTab(String(v));
        }}
      >
        <TabsList className="h-auto min-h-11">
          <TabsTrigger value="studio" className="min-h-11 px-4">
            Recap generator
          </TabsTrigger>
          <TabsTrigger
            disabled={saving}
            value="library"
            className="min-h-11 px-4"
          >
            Saved captures
          </TabsTrigger>
        </TabsList>
        <TabsContent value="studio" className="mt-5 space-y-5">
          {!data.career.settled ? (
            <EmptyState
              title="Your first recap starts with a result"
              description="Log a pick and return after it settles. Pending picks never count as wins."
              action={
                <Button
                  render={<Link href="/dashboard/picks/new" />}
                  nativeButton={false}
                >
                  Log a pick
                </Button>
              }
            />
          ) : null}
          <div className="grid min-w-0 gap-6 @min-[60rem]/main:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
            <section
              tabIndex={-1}
              id="recap-options"
              className="border-border bg-card min-w-0 scroll-mt-24 space-y-5 rounded-xl border p-4 sm:p-5"
            >
              <SectionHeader icon={Sparkles} title="Build your recap" />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  className="min-h-11"
                  onClick={saveSettings}
                  disabled={!summary}
                >
                  Save settings
                </Button>
                <Button
                  variant="outline"
                  className="min-h-11"
                  onClick={loadSettings}
                >
                  Load settings
                </Button>
              </div>
              <p className="text-muted-foreground text-sm">
                Reuse your settings on this device. Relative timeframes
                recalculate from the latest results.
              </p>
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-semibold">
                  Recap graphic
                </legend>
                {/* The kinds do not fit across the 19rem sidebar, so they stack
                    there and only sit in a row while the panel is full width. */}
                <div className="grid grid-cols-2 gap-2 @min-[40rem]/main:grid-cols-3 @min-[60rem]/main:grid-cols-1">
                  {KIND_OPTIONS.map(({ key, label }) => {
                    // The rank card is earned, not offered: a capper who is not
                    // top 20 anywhere cannot select it, and the hint below says
                    // why rather than leaving a dead button.
                    const locked = key === "rank" && !placements.length;
                    return (
                      <Button
                        key={key}
                        variant={options.kind === key ? "default" : "outline"}
                        className="min-h-11 px-2"
                        aria-pressed={options.kind === key}
                        disabled={locked}
                        title={locked ? rankLockedHint : undefined}
                        onClick={() => update({ kind: key })}
                      >
                        {label}
                      </Button>
                    );
                  })}
                </div>
                {!placements.length ? (
                  <p className="text-muted-foreground text-xs">
                    {rankLockedHint}
                  </p>
                ) : null}
              </fieldset>
              {/* A rank card takes its scope from the standing itself, so the
                  timeframe and sport pickers would only contradict it. */}
              {options.kind !== "calendar" && options.kind !== "rank" ? (
                <div className="space-y-2">
                  <label
                    htmlFor="recap-period"
                    className="text-sm font-semibold"
                  >
                    Timeframe
                  </label>
                  <select
                    id="recap-period"
                    className={field}
                    value={options.period}
                    onChange={(e) =>
                      update({ period: e.target.value as RecapPeriod })
                    }
                  >
                    {RECAP_PERIODS.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-2">
                  <label htmlFor="recap-span" className="text-sm font-semibold">
                    Days covered
                  </label>
                  <select
                    id="recap-span"
                    className={field}
                    value={options.calendarSpan}
                    aria-describedby="recap-span-note"
                    onChange={(e) =>
                      update({
                        calendarSpan: e.target
                          .value as RecapOptions["calendarSpan"],
                      })
                    }
                  >
                    {RECAP_CALENDAR_SPANS.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {options.calendarSpan === "month" ? (
                    <>
                      <label htmlFor="recap-month" className="text-sm">
                        Month
                      </label>
                      <input
                        id="recap-month"
                        type="month"
                        className={field}
                        max={data.today.slice(0, 7)}
                        value={options.month}
                        onInput={(e) =>
                          update({ month: e.currentTarget.value })
                        }
                        onChange={(e) => update({ month: e.target.value })}
                      />
                    </>
                  ) : null}
                  <p
                    id="recap-span-note"
                    className="text-muted-foreground text-sm"
                  >
                    {spanNote}
                  </p>
                </div>
              )}
              {options.kind === "calendar" &&
              options.calendarSpan === "custom" ? (
                <div className="grid gap-3 sm:grid-cols-2 @min-[60rem]/main:grid-cols-1">
                  <div>
                    <label htmlFor="recap-span-from" className="text-sm">
                      Start date
                    </label>
                    <input
                      id="recap-span-from"
                      type="date"
                      className={field}
                      value={options.from}
                      max={data.today}
                      onInput={(e) => update({ from: e.currentTarget.value })}
                      onChange={(e) => update({ from: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="recap-span-to" className="text-sm">
                      End date
                    </label>
                    <input
                      id="recap-span-to"
                      type="date"
                      className={field}
                      value={options.to}
                      max={data.today}
                      onInput={(e) => update({ to: e.currentTarget.value })}
                      onChange={(e) => update({ to: e.target.value })}
                    />
                  </div>
                </div>
              ) : null}
              {options.kind !== "calendar" && options.period === "custom" ? (
                <div className="grid gap-3 sm:grid-cols-2 @min-[60rem]/main:grid-cols-1">
                  <div>
                    <label htmlFor="recap-from" className="text-sm">
                      Start date
                    </label>
                    <input
                      id="recap-from"
                      type="date"
                      className={field}
                      value={options.from}
                      max={data.today}
                      onInput={(e) => update({ from: e.currentTarget.value })}
                      onChange={(e) => update({ from: e.target.value })}
                    />
                  </div>
                  <div>
                    <label htmlFor="recap-to" className="text-sm">
                      End date
                    </label>
                    <input
                      id="recap-to"
                      type="date"
                      className={field}
                      value={options.to}
                      max={data.today}
                      onInput={(e) => update({ to: e.currentTarget.value })}
                      onChange={(e) => update({ to: e.target.value })}
                    />
                  </div>
                </div>
              ) : null}
              {options.kind !== "rank" ? (
                <div className="space-y-2">
                  <label
                    htmlFor="recap-sport"
                    className="text-sm font-semibold"
                  >
                    Sport
                  </label>
                  <select
                    id="recap-sport"
                    className={field}
                    value={options.sport}
                    onChange={(e) => update({ sport: e.target.value })}
                  >
                    <option value="ALL">All sports</option>
                    {sportKeys.map((s) => (
                      <option key={s} value={s}>
                        {sportLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {options.kind === "rank" && placements.length ? (
                <div className="space-y-2">
                  <label
                    htmlFor="recap-placement"
                    className="text-sm font-semibold"
                  >
                    Standing to publish
                  </label>
                  <select
                    id="recap-placement"
                    className={field}
                    value={activePlacement ? placementId(activePlacement) : ""}
                    aria-describedby="recap-placement-note"
                    onChange={(e) => update({ placement: e.target.value })}
                  >
                    {placements.map((p) => (
                      <option key={placementId(p)} value={placementId(p)}>
                        {placementRankLabel(p)} — {placementScopeLabel(p)}
                      </option>
                    ))}
                  </select>
                  <p
                    id="recap-placement-note"
                    className="text-muted-foreground text-xs"
                  >
                    {activePlacement
                      ? `Every figure comes from the live board, so this card matches what a visitor sees. It rests on ${activePlacement.settled} settled ${activePlacement.settled === 1 ? "pick" : "picks"}, which the card prints next to the rank.`
                      : ""}
                  </p>
                </div>
              ) : null}
              {options.kind === "picks" ? (
                <div className="space-y-2">
                  <label
                    htmlFor="recap-picks"
                    className="text-sm font-semibold"
                  >
                    Picks shown
                  </label>
                  <input
                    id="recap-picks"
                    className={field}
                    type="number"
                    min={RECAP_PICK_MINIMUM}
                    max={pickCeiling}
                    value={options.picks}
                    aria-describedby="recap-picks-note"
                    onChange={(e) =>
                      update({
                        picks: Math.floor(Number(e.target.value)) || 0,
                      })
                    }
                  />
                  <p
                    id="recap-picks-note"
                    className="text-muted-foreground text-sm"
                  >
                    {pickNote}
                  </p>
                </div>
              ) : null}
              {options.kind === "performance" ? (
                <fieldset className="space-y-3">
                  <legend className="text-sm font-semibold">
                    Find your best recap
                  </legend>
                  <label
                    htmlFor="recap-minimum"
                    className="text-muted-foreground text-sm"
                  >
                    Minimum settled picks
                  </label>
                  <input
                    id="recap-minimum"
                    className={field}
                    type="number"
                    min="1"
                    max="100000"
                    value={minimum}
                    onChange={(e) =>
                      setMinimum(
                        Math.max(1, Math.floor(Number(e.target.value) || 1)),
                      )
                    }
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      className="min-h-11"
                      onClick={() => findBest("units")}
                    >
                      Best units
                    </Button>
                    <Button
                      variant="outline"
                      className="min-h-11"
                      onClick={() => findBest("roi")}
                    >
                      Best ROI
                    </Button>
                    <Button
                      variant="outline"
                      className="min-h-11"
                      onClick={() => findBest("winPct")}
                    >
                      Best win %
                    </Button>
                  </div>
                  <p role="status" className="text-muted-foreground text-sm">
                    {bestNote ||
                      "Compares Yesterday, L7, L14, L30, L60, L90, YTD and All Time for this sport."}
                  </p>
                </fieldset>
              ) : null}
              <fieldset className="border-border space-y-1 border-t pt-4">
                <legend className="text-sm font-semibold">
                  On the graphic
                </legend>
                {(
                  Object.entries({
                    // No date toggle: the owner wants the period and the
                    // generation date on every recap, always.
                    sport:
                      options.kind === "calendar"
                        ? "Sport"
                        : "Sport & win rate",
                    units: "Net units",
                    record: "W–L record",
                    roi: "ROI",
                  }) as [keyof RecapOptions["visible"], string][]
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-sm"
                  >
                    {label}
                    <input
                      type="checkbox"
                      className="accent-primary size-5"
                      checked={options.visible[key]}
                      onChange={(e) =>
                        update({
                          visible: {
                            ...options.visible,
                            [key]: e.target.checked,
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </fieldset>
              <div className="space-y-2">
                <label htmlFor="recap-format" className="text-sm font-semibold">
                  Graphic size
                </label>
                <select
                  id="recap-format"
                  className={field}
                  value={options.format}
                  onChange={(e) =>
                    update({ format: e.target.value as RecapOptions["format"] })
                  }
                >
                  <option value="portrait">Portrait · 1080 × 1350</option>
                  <option value="square">Square · 1080 × 1080</option>
                  <option value="story">Story · 1080 × 1920</option>
                </select>
              </div>
              <p className="text-muted-foreground text-sm">
                Your profile logo is used automatically, shaped to its own
                proportions. Without one the graphic uses your initials.{" "}
                <Link
                  href="/dashboard/profile"
                  className="text-[color:var(--scl-pink-text)] underline"
                >
                  Edit your profile logo
                </Link>
                .
              </p>
              <p className="text-muted-foreground text-sm">
                Dates use Eastern Time and event slate dates. Rolling day ranges
                end yesterday. Year to date includes today. All Time includes
                every settled career result. Parlays count once and multi-sport
                tickets have their own bucket.
              </p>
            </section>
            <div className="min-w-0 space-y-5">
              <section
                className="border-border bg-card min-w-0 scroll-mt-24 rounded-xl border p-4 sm:p-6"
                id="graphic-preview"
                tabIndex={-1}
                aria-label="Recap preview"
              >
                <div className="mb-4 flex flex-wrap justify-between gap-2 text-sm">
                  <span className="scl-display text-xl font-semibold">
                    Graphic preview
                  </span>
                  <span className="text-muted-foreground">
                    {RECAP_DIMENSIONS[options.format].join(" × ")} PNG
                  </span>
                </div>
                {result.error || renderError ? (
                  <p role="alert" className="text-neg mb-3">
                    {result.error || renderError}
                  </p>
                ) : null}
                <div aria-busy={!ready} className="mx-auto max-w-md">
                  <canvas
                    ref={canvas}
                    width="1080"
                    height="1350"
                    role="img"
                    aria-label={`${summary?.title ?? "Invalid selection"} ${label} recap graphic`}
                    className={`h-auto w-full rounded-lg ${ready ? "" : "opacity-40"}`}
                  />
                </div>
                <p role="status" className="text-muted-foreground mt-3 text-sm">
                  {ready
                    ? rendered.fallback
                      ? "Initials used \u2014 no profile logo on this account."
                      : "Capper profile logo applied."
                    : result.error
                      ? "Fix the selected dates to generate a graphic."
                      : renderError
                        ? "Graphic unavailable."
                        : "Preparing graphic…"}
                </p>
                {ready && rendered.artworkFallback ? (
                  <p
                    role="status"
                    className="text-muted-foreground mt-2 text-sm"
                  >
                    Some artwork could not load. This preview and export use
                    fallback styling.
                  </p>
                ) : null}
                {summary ? (
                  <p className="text-muted-foreground mt-2 text-sm">
                    {summary.stats.settled} settled picks
                    {summary.coverage ? ` · ${summary.coverage}` : ""}
                  </p>
                ) : null}
              </section>
              <section className="border-border bg-card space-y-4 rounded-xl border p-4 sm:p-5">
                <a
                  className="scl-shortcut inline-flex @min-[60rem]/main:hidden"
                  href="#recap-options"
                >
                  <ArrowUp className="size-4" aria-hidden />
                  Edit settings
                </a>
                <SectionHeader icon={Share2} title="Capture and share" />
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="min-h-11"
                    disabled={!ready}
                    onClick={download}
                  >
                    <Download aria-hidden />
                    Download graphic
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={!ready || saving}
                    onClick={save}
                  >
                    <Camera aria-hidden />
                    {saving ? "Saving…" : "Save capture"}
                  </Button>
                </div>
                <div className="space-y-2">
                  <label
                    htmlFor="recap-caption"
                    className="text-sm font-semibold"
                  >
                    Post caption
                  </label>
                  <textarea
                    id="recap-caption"
                    className={field + " min-h-40"}
                    value={caption}
                    onChange={(e) => setCustomCaption(e.target.value)}
                  />
                  <Button
                    variant="ghost"
                    className="min-h-11"
                    onClick={() => setCustomCaption(null)}
                  >
                    Reset caption
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={!ready}
                    onClick={() => prepare("instagram")}
                  >
                    Instagram
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={!ready}
                    onClick={() => prepare("twitter")}
                  >
                    X / Twitter
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={!ready}
                    onClick={() => prepare("messages")}
                  >
                    Messages
                  </Button>
                </div>
                <p className="text-muted-foreground text-sm">
                  Download and post manually, or review a sharing handoff.
                  Direct publishing from the admin panel requires connected
                  platform accounts and is not enabled. Nothing is posted
                  automatically.
                </p>
              </section>
            </div>
          </div>
        </TabsContent>
        <TabsContent value="library" className="mt-5">
          <RecapLibrary key={data.userId} userId={data.userId} />
        </TabsContent>
      </Tabs>
      {share ? (
        <RecapShareDialog
          share={share}
          onClose={() => setShare(null)}
          onCaptionChange={setCustomCaption}
        />
      ) : null}
    </div>
  );
}
