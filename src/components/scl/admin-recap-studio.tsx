"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Share2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/scl/section";
import {
  RecapShareDialog,
  type RecapShare,
  type RecapShareTarget,
} from "@/components/scl/recap-share-dialog";
import { SPORTS } from "@/lib/constants";
import { LEADERBOARD_WINDOWS, type LeaderboardWindow } from "@/lib/leaderboard";
import { sportLabel } from "@/lib/legacy-sport-records";
import {
  ADMIN_RECAP_FORMATS,
  ADMIN_RECAP_KINDS,
  LEADERBOARD_RECAP_ROWS,
  PODIUM_RECAP_ROWS,
  X_CAPTION_LIMIT,
  adminRecapCaptions,
  adminRecapHeadline,
  adminRecapRangeLabel,
  resolveAdminRecapOptions,
  scheduleRows,
  xCaptionLength,
  type AdminRecapData,
  type AdminRecapKind,
  type AdminRecapOptions,
  type AdminRecapRow,
} from "@/lib/admin-recaps";
import {
  adminRecapFileName,
  renderAdminRecap,
} from "@/lib/admin-recap-graphic";
import {
  RECAP_DIMENSIONS,
  RECAP_FONTS,
  canvasPng,
  downloadRecap,
} from "@/lib/recap-graphic";

const field =
  "border-input bg-background focus-visible:ring-ring min-h-11 w-full min-w-0 rounded-lg border px-3 py-2 text-base focus-visible:ring-2";

export type AdminRecapStudioData = AdminRecapData & {
  honorsPeriods: { key: string; label: string }[];
  failed: boolean;
};

const FORMAT_LABELS: Record<(typeof ADMIN_RECAP_FORMATS)[number], string> = {
  portrait: "Portrait · 1080 × 1350",
  square: "Square · 1080 × 1080",
  story: "Story · 1080 × 1920",
};

/** Resolve the product's real font stacks off the DOM (next/font hashes them). */
function domFonts() {
  const styles = getComputedStyle(document.documentElement);
  const face = (token: string, fallback: string) => {
    const resolved = styles.getPropertyValue(token).trim();
    return resolved && !resolved.includes("var(") ? resolved : fallback;
  };
  return {
    display: face("--scl-font-display", RECAP_FONTS.display),
    ui: face("--scl-font-ui", RECAP_FONTS.ui),
    data: face("--scl-font-data", RECAP_FONTS.data),
  };
}

export function AdminRecapStudio({
  initial,
  initialOptions,
  initialPositiveOnly,
  /**
   * Reload the board from the admin API when the filters change. The QA
   * fixture turns this off so the graphics can be reviewed without an admin
   * session, against data that cannot age into an empty board.
   */
  liveBoard = true,
}: {
  initial: AdminRecapStudioData;
  initialOptions: AdminRecapOptions;
  initialPositiveOnly: boolean;
  liveBoard?: boolean;
}) {
  /** What the pickers say. `options` is what that means today. */
  const [selected, setOptions] = useState(initialOptions);
  const [positiveOnly, setPositiveOnly] = useState(initialPositiveOnly);
  const [data, setData] = useState(initial);
  const options = useMemo(
    () => resolveAdminRecapOptions(selected, data.today),
    [selected, data.today],
  );
  const [loadError, setLoadError] = useState("");
  const [podiumIndex, setPodiumIndex] = useState(0);
  const [renderedKey, setRenderedKey] = useState("");
  const [renderError, setRenderError] = useState("");
  const [customInstagram, setCustomInstagram] = useState<string | null>(null);
  const [customX, setCustomX] = useState<string | null>(null);
  const [share, setShare] = useState<RecapShare | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // Board rows the last render actually fitted on the canvas.
  const [rowsDrawn, setRowsDrawn] = useState(0);

  const label =
    options.sport === "ALL" ? "All sports" : sportLabel(options.sport);

  /** The rows the graphic will actually draw, after the positive-only rule. */
  const shown: AdminRecapRow[] = useMemo(
    () => scheduleRows(data.rows, { positiveOnly, options }),
    [data.rows, positiveOnly, options],
  );

  const graphicData: AdminRecapData = useMemo(
    () => ({ ...data, rows: shown }),
    [data, shown],
  );

  function update(patch: Partial<AdminRecapOptions>) {
    setOptions((o) => ({ ...o, ...patch }));
    if (Object.keys(patch).some((key) => key !== "format")) {
      setCustomInstagram(null);
      setCustomX(null);
    }
  }

  // Board reload. The window, sport, metric and honors period all change what
  // the server must count, so they are fetched rather than filtered on the
  // client: a recap must show the same numbers as the public board.
  const { window: w, sport, metric, honorsPeriodKey } = options;
  const filterKey = `${w}|${sport}|${metric}|${honorsPeriodKey}`;
  // Loading is derived, not a second piece of state: the board on screen
  // either answers the current filters or it does not.
  const [loadedKey, setLoadedKey] = useState(filterKey);
  const loading = liveBoard && loadedKey !== filterKey;
  useEffect(() => {
    if (!liveBoard) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ window: w, sport, metric });
    if (honorsPeriodKey) query.set("period", honorsPeriodKey);
    const key = `${w}|${sport}|${metric}|${honorsPeriodKey}`;
    fetch(`/api/admin/recaps?${query.toString()}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw Error(String(response.status));
        const next = (await response.json()) as AdminRecapStudioData;
        setData(next);
        setLoadError(
          next.failed
            ? "The leaderboard query soft-failed. These numbers may be incomplete — refresh before posting."
            : "",
        );
        setLoadedKey(key);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setLoadError("Could not load the board for these filters.");
        // Mark it loaded anyway: the error is on screen, and leaving the
        // studio in a permanent "loading" state hides it.
        setLoadedKey(key);
      });
    return () => controller.abort();
  }, [w, sport, metric, honorsPeriodKey, liveBoard]);

  const key = JSON.stringify({ options, podiumIndex, graphicData });
  const empty =
    options.kind === "honors" ? data.honors.length === 0 : shown.length === 0;
  const ready = renderedKey === key && !renderError && !loading && !empty;

  useEffect(() => {
    // Nothing to draw. The render key includes the rows, so `ready` is
    // already false and the last graphic stays dimmed behind the notice.
    if (empty) return;
    let active = true;
    const offscreen = document.createElement("canvas");
    renderAdminRecap(offscreen, {
      data: graphicData,
      options,
      sportLabel: label,
      podiumIndex,
      fonts: domFonts(),
    })
      .then((result) => {
        if (!active || !canvas.current) return;
        setRowsDrawn(result.rowsDrawn);
        canvas.current.width = offscreen.width;
        canvas.current.height = offscreen.height;
        canvas.current.getContext("2d")?.drawImage(offscreen, 0, 0);
        setRenderedKey(key);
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
  }, [graphicData, options, label, podiumIndex, key, empty]);

  const generated = useMemo(
    () => adminRecapCaptions(graphicData, options, label),
    [graphicData, options, label],
  );
  const instagram = customInstagram ?? generated.instagram;
  const x = customX ?? generated.x;
  const xLength = xCaptionLength(x);

  const filename = adminRecapFileName(
    options,
    data,
    options.kind === "podium" ? podiumIndex : undefined,
  );

  const png = useCallback(async () => {
    if (!ready || !canvas.current) return null;
    return canvasPng(canvas.current);
  }, [ready]);

  async function download() {
    try {
      const blob = await png();
      if (!blob) return;
      downloadRecap(blob, filename);
      toast.success("Recap PNG downloaded");
    } catch {
      toast.error("Download failed. Please try again.");
    }
  }

  async function prepare(target: RecapShareTarget) {
    try {
      const blob = await png();
      if (!blob) return;
      setShare({
        png: blob,
        caption: target === "twitter" ? x : instagram,
        filename,
        target,
      });
    } catch {
      toast.error("Could not prepare the graphic.");
    }
  }

  const range = adminRecapRangeLabel(options.window);

  return (
    <div className="space-y-5">
      <div className="grid min-w-0 gap-6 @min-[60rem]/main:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <section className="border-border bg-card min-w-0 space-y-5 rounded-xl border p-4 sm:p-5">
          <SectionHeader icon={Sparkles} title="Build a recap" />

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">Recap type</legend>
            <div className="grid gap-2">
              {ADMIN_RECAP_KINDS.map(([kind, kindLabel]) => (
                <Button
                  key={kind}
                  variant={options.kind === kind ? "default" : "outline"}
                  className="min-h-11 justify-start px-3"
                  aria-pressed={options.kind === kind}
                  onClick={() => update({ kind: kind as AdminRecapKind })}
                >
                  {kindLabel}
                </Button>
              ))}
            </div>
          </fieldset>

          {options.kind === "honors" ? (
            <div className="space-y-2">
              <label
                htmlFor="admin-recap-period"
                className="text-sm font-semibold"
              >
                Honors month
              </label>
              <select
                id="admin-recap-period"
                className={field}
                value={options.honorsPeriodKey}
                onChange={(e) => update({ honorsPeriodKey: e.target.value })}
              >
                <option value="">Latest completed month</option>
                {data.honorsPeriods.map((period) => (
                  <option key={period.key} value={period.key}>
                    {period.label}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-2">
              <label
                htmlFor="admin-recap-window"
                className="text-sm font-semibold"
              >
                Timeframe
              </label>
              <select
                id="admin-recap-window"
                className={field}
                value={selected.window}
                onChange={(e) =>
                  update({ window: e.target.value as LeaderboardWindow })
                }
              >
                {LEADERBOARD_WINDOWS.map((window) => (
                  <option key={window.key} value={window.key}>
                    {window.longLabel}
                  </option>
                ))}
              </select>
              <p className="text-muted-foreground text-sm">{range}</p>
              {options.window !== selected.window ? (
                <p className="text-muted-foreground text-sm">
                  This period started today and has no completed days yet, so
                  the recap covers the one that just ended.
                </p>
              ) : null}
            </div>
          )}

          <div className="space-y-2">
            <label
              htmlFor="admin-recap-sport"
              className="text-sm font-semibold"
            >
              Sport
            </label>
            <select
              id="admin-recap-sport"
              className={field}
              value={options.sport}
              onChange={(e) => update({ sport: e.target.value })}
            >
              <option value="ALL">All sports</option>
              {SPORTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">
              {options.kind === "honors" ? "Honors column" : "Ranked by"}
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {(["units", "roi"] as const).map((metricKey) => (
                <Button
                  key={metricKey}
                  variant={options.metric === metricKey ? "default" : "outline"}
                  className="min-h-11 px-2"
                  aria-pressed={options.metric === metricKey}
                  onClick={() => update({ metric: metricKey })}
                >
                  {metricKey === "units" ? "Units" : "ROI %"}
                </Button>
              ))}
            </div>
          </fieldset>

          {options.kind === "podium" ? (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold">
                Podium card
              </legend>
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: PODIUM_RECAP_ROWS }, (_, index) => (
                  <Button
                    key={index}
                    variant={podiumIndex === index ? "default" : "outline"}
                    className="min-h-11 px-2"
                    aria-pressed={podiumIndex === index}
                    disabled={!shown[index]}
                    onClick={() => setPodiumIndex(index)}
                  >
                    {["1st", "2nd", "3rd"][index]}
                  </Button>
                ))}
              </div>
              <p className="text-muted-foreground text-sm">
                One card per capper. Download all three for a carousel.
              </p>
            </fieldset>
          ) : null}

          {options.kind !== "honors" ? (
            <label className="flex min-h-11 cursor-pointer items-start justify-between gap-4 text-sm">
              <span>
                Positive cappers only
                <span className="text-muted-foreground block">
                  Keeps only cappers up in both units and ROI.
                </span>
              </span>
              <input
                type="checkbox"
                className="accent-primary mt-1 size-5"
                checked={positiveOnly}
                onChange={(e) => setPositiveOnly(e.target.checked)}
              />
            </label>
          ) : null}

          <div className="space-y-2">
            <label
              htmlFor="admin-recap-format"
              className="text-sm font-semibold"
            >
              Graphic size
            </label>
            <select
              id="admin-recap-format"
              className={field}
              value={options.format}
              onChange={(e) =>
                update({
                  format: e.target.value as AdminRecapOptions["format"],
                })
              }
            >
              {ADMIN_RECAP_FORMATS.map((format) => (
                <option key={format} value={format}>
                  {FORMAT_LABELS[format]}
                </option>
              ))}
            </select>
          </div>

          <p className="text-muted-foreground text-sm">
            Every graphic carries the verification line and the disclaimer.
            Dates use Eastern Time and event slate days, the same as the public
            leaderboard.
          </p>
        </section>

        <div className="min-w-0 space-y-5">
          <section
            className="border-border bg-card min-w-0 rounded-xl border p-4 sm:p-6"
            aria-label="Recap preview"
          >
            <div className="mb-4 flex flex-wrap justify-between gap-2 text-sm">
              <span>{adminRecapHeadline(options, label)}</span>
              <span className="text-muted-foreground">
                {RECAP_DIMENSIONS[options.format].join(" × ")} PNG
              </span>
            </div>
            {loadError || renderError ? (
              <p role="alert" className="text-neg mb-3">
                {loadError || renderError}
              </p>
            ) : null}
            <div aria-busy={!ready} className="mx-auto max-w-md">
              <canvas
                ref={canvas}
                width="1080"
                height="1350"
                role="img"
                aria-label={`${adminRecapHeadline(options, label)} recap graphic`}
                className={`h-auto w-full rounded-lg ${ready ? "" : "opacity-40"}`}
              />
            </div>
            <p role="status" className="text-muted-foreground mt-3 text-sm">
              {empty
                ? options.kind === "honors"
                  ? "No monthly honors have been awarded for this month and column."
                  : positiveOnly
                    ? "No capper on this board is up in both units and ROI."
                    : "This board has no qualifying cappers."
                : loading
                  ? "Loading the board…"
                  : ready
                    ? options.kind === "honors"
                      ? `${data.honors.length} honors`
                      : options.kind === "leaderboard" &&
                          rowsDrawn > 0 &&
                          rowsDrawn < shown.length
                        ? `${rowsDrawn} of ${shown.length} cappers shown — this size fits ${rowsDrawn} rows at a readable size. Portrait or story shows all ${shown.length}.`
                        : `${shown.length} of ${LEADERBOARD_RECAP_ROWS} capper slots filled`
                    : "Preparing graphic…"}
            </p>
          </section>

          <section className="border-border bg-card space-y-4 rounded-xl border p-4 sm:p-5">
            <SectionHeader icon={Share2} title="Captions and sharing" />
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11" disabled={!ready} onClick={download}>
                <Download aria-hidden />
                Download graphic
              </Button>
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
            </div>

            <div className="space-y-2">
              <label
                htmlFor="admin-recap-caption-ig"
                className="text-sm font-semibold"
              >
                Instagram caption
              </label>
              <textarea
                id="admin-recap-caption-ig"
                className={field + " min-h-44"}
                value={instagram}
                onChange={(e) => setCustomInstagram(e.target.value)}
              />
              <Button
                variant="ghost"
                className="min-h-11"
                onClick={() => setCustomInstagram(null)}
              >
                Reset Instagram caption
              </Button>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="admin-recap-caption-x"
                className="text-sm font-semibold"
              >
                X caption
              </label>
              <textarea
                id="admin-recap-caption-x"
                className={field + " min-h-32"}
                value={x}
                onChange={(e) => setCustomX(e.target.value)}
              />
              <p
                role="status"
                className={`text-sm ${xLength > X_CAPTION_LIMIT ? "text-neg" : "text-muted-foreground"}`}
              >
                {xLength} / {X_CAPTION_LIMIT} characters
                {xLength > X_CAPTION_LIMIT
                  ? " — X will refuse this post."
                  : ". Links count as 23."}
              </p>
              <Button
                variant="ghost"
                className="min-h-11"
                onClick={() => setCustomX(null)}
              >
                Reset X caption
              </Button>
            </div>

            <p className="text-muted-foreground text-sm">
              Download and post manually, or review a sharing handoff. Direct
              publishing from SCL requires connected platform accounts and is
              not enabled. Nothing is posted automatically.
            </p>
          </section>
        </div>
      </div>
      {share ? (
        <RecapShareDialog share={share} onClose={() => setShare(null)} />
      ) : null}
    </div>
  );
}
