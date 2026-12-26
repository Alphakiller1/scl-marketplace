import { SCL_PUBLIC_DOMAIN, SCL_RECAP_PITCH } from "@/lib/brand";
import { formatPct, formatRecord, formatRoi, formatUnits } from "@/lib/format";
import { recapPhotoUrl } from "@/lib/recap-artwork";
import { OG, RECAP_CALENDAR as C } from "@/lib/og/tokens";
import {
  RECAP_PERIOD_WINDOW,
  type RecapData,
  type RecapOptions,
  type RecapSummary,
} from "@/lib/recaps";

import {
  createRecapDesign,
  displayValue,
  loadRecapImage,
  recapLogo,
  RECAP_FONTS,
  tone,
  type RecapCanvas,
  type RecapImage,
  type RecapImageLoader,
  type RecapFonts,
  type RecapDesign,
  type Metric,
} from "@/lib/recap-design";
export {
  resolveRecapFonts,
  RECAP_DIMENSIONS,
  RECAP_FONTS,
  snapWeight,
  avatarHue,
  avatarInitials,
  asOfLabel,
  oklch,
  loadRecapFonts,
  loadRecapImage,
  type Face,
  type RecapFonts,
  type RecapCanvas,
  type RecapImage,
} from "@/lib/recap-design";
/**
 * The words posted beside the graphic.
 *
 * Owner changes: the date range drops "(ET)", the dated-picks caveat is
 * gone, the pitch line closes it, and the profile link carries the recap's
 * own window so a reader lands on the period the graphic claims rather than
 * on the capper's default scope.
 */
export const RECAP_PITCH = SCL_RECAP_PITCH;

export function recapProfileUrl(data: RecapData, o: RecapOptions) {
  const base = `https://${SCL_PUBLIC_DOMAIN}`;
  if (!data.handle) return base;
  const url = `${base}/cappers/${encodeURIComponent(data.handle.replace(/^@/, ""))}`;
  const window =
    o.kind === "calendar" ? undefined : RECAP_PERIOD_WINDOW[o.period];
  return window ? `${url}?window=${window}` : url;
}

export function recapCaption(
  data: RecapData,
  o: RecapOptions,
  s: RecapSummary,
  sportLabel: string,
) {
  const facts = [
    s.title + " recap — " + data.name,
    `${s.start === "1900-01-01" ? "Career" : s.start} to ${s.end > data.today ? data.today : s.end}`,
    o.visible.sport ? sportLabel : "",
    o.visible.record
      ? `${formatRecord(s.stats.wins, s.stats.losses, s.stats.pushes)} W–L${s.stats.pushes ? "–P" : ""}`
      : "",
    o.visible.units ? formatUnits(displayValue(s.stats.units, 2)) + " net" : "",
    o.visible.roi ? formatRoi(displayValue(s.stats.roi, 1)) + " ROI" : "",
    s.coverage,
  ].filter(Boolean);
  return [facts.join("\n"), RECAP_PITCH, recapProfileUrl(data, o)].join("\n\n");
}
/** Browser previews, saved captures and server exports share this renderer. */
export async function renderRecap(
  canvas: RecapCanvas,
  data: RecapData,
  o: RecapOptions,
  s: RecapSummary,
  sportLabel: string,
  fonts: RecapFonts = RECAP_FONTS,
  load: RecapImageLoader = loadRecapImage,
  createPath: (svg: string) => Path2D = (svg) => new Path2D(svg),
) {
  const calendar = o.kind === "calendar";
  const photoUrl = recapPhotoUrl(o.sport, o.visible.sport),
    neutral = recapPhotoUrl("", false);
  let artworkFallback = false;
  const artwork = calendar
    ? undefined
    : load(photoUrl).catch(() => {
        artworkFallback = true;
        return photoUrl === neutral ? null : load(neutral).catch(() => null);
      });
  const [design, logo, photo] = await Promise.all([
    createRecapDesign(canvas, o.format, fonts, createPath),
    recapLogo(data, load),
    artwork,
  ]);
  const { size, begin, header, footer, identity, metrics, txt } = design;
  header(data.today, photo);
  const sport =
    o.visible.sport && o.sport !== "ALL" ? sportLabel.toUpperCase() : "";
  const fields: Metric[] = [];
  const { wins, losses, pushes } = s.stats;
  const units = displayValue(s.stats.units, 2),
    roi = displayValue(s.stats.roi, 1);
  if (o.visible.record)
    fields.push({
      label: pushes ? "RECORD · W–L–P" : "RECORD · W–L",
      value: formatRecord(wins, losses, pushes),
    });
  if (o.visible.units)
    fields.push({
      label: "NET UNITS",
      value: formatUnits(units),
      numeric: units,
    });
  if (!calendar && o.visible.sport)
    fields.push({
      label: "WIN RATE",
      value: wins + losses ? formatPct(s.stats.winPct) : "--",
    });
  if (o.visible.roi)
    fields.push({ label: "ROI", value: formatRoi(roi), numeric: roi });
  if (calendar)
    drawCalendar(design, data, logo, s, sport, fields, o.visible.units);
  else {
    const start = size(424, 527, 800),
      block = start - begin;
    const period =
      o.period === "custom" ? s.start + " – " + s.end : s.title.toUpperCase();
    txt(
      [sport, period].filter(Boolean).join("   /   "),
      540,
      begin + block * 0.16,
      size(26, 31, 37),
      OG.pinkInk,
      "ui",
      700,
      "center",
      900,
      5,
    );
    txt(
      "PERFORMANCE RECAP",
      540,
      begin + block * 0.41,
      size(95, 109, 119),
      OG.text,
      "display",
      700,
      "center",
      962,
    );
    identity(
      data,
      logo,
      begin + block * 0.76,
      size(78, 101, 135),
      size(43, 51, 60),
      size(25, 28, 34),
    );
    const full = size(315, 365, 480);
    metrics(
      fields,
      start,
      fields.length > 2 ? full : full * 0.57,
      2,
      size(68, 77, 83),
    );
  }
  footer(s.independentlyVerified, s.coverage);
  return { usedFallback: !logo, artworkFallback };
}

function drawCalendar(
  design: RecapDesign,
  data: RecapData,
  logo: RecapImage | null,
  s: RecapSummary,
  sport: string,
  fields: Metric[],
  showUnits: boolean,
) {
  const { size, txt, begin, foot, identity, rect, metrics } = design;
  const side = size(74, 88, 109);
  const stacked = design.needsIdentityRow(data, logo, side);
  const hero = size(176, 240, 325),
    mid = begin + hero / 2;
  txt(
    [sport, "MONTHLY RECAP"].filter(Boolean).join(" / "),
    57,
    mid - size(59, 77, 100),
    size(22, 24, 28),
    OG.pinkText,
    "ui",
    700,
    "left",
    570,
    3,
  );
  txt(
    s.title.toUpperCase(),
    54,
    mid - 1,
    size(94, 111, 128),
    OG.text,
    "display",
    700,
    "left",
    stacked ? 920 : size(558, 578, 560),
  );
  txt(
    showUnits ? "DAILY NET UNITS" : "ACTIVITY BY DAY",
    stacked ? 1024 : 58,
    stacked ? mid - size(59, 77, 100) : mid + size(59, 78, 98),
    size(20, 23, 26),
    OG.mutedData,
    "ui",
    700,
    stacked ? "right" : "left",
    stacked ? 340 : 570,
    2,
  );
  identity(
    data,
    logo,
    stacked ? begin + hero + 6 : mid,
    side,
    size(32, 37, 41),
    size(22, 23, 26),
    !stacked,
  );
  const top = begin + hero + (stacked ? side / 2 + size(25, 33, 40) : 0);
  const summaryH = fields.length ? size(101, 138, 195) : 0,
    bottom = foot - size(15, 30, 60),
    summaryY = bottom - summaryH,
    th = size(40, 52, 68);
  const gap = size(6, 8, 10),
    cw = (968 - 6 * gap) / 7,
    first = new Date(s.start + "T12:00:00Z").getUTCDay(),
    weeks = Math.ceil((first + s.days.length) / 7);
  const gridY = top + th;
  const step = (summaryY - size(12, 19, 32) - gridY) / weeks;
  rect(56, top, 968, bottom - top, C.backdrop, 10);
  rect(56, top, 968, th, OG.ink700, 7);
  for (const [i, name] of [
    "SUN",
    "MON",
    "TUE",
    "WED",
    "THU",
    "FRI",
    "SAT",
  ].entries())
    txt(
      name,
      56 + (cw + gap) * i + cw / 2,
      top + th / 2,
      size(18, 21, 24),
      OG.text,
      "ui",
      600,
      "center",
      112,
      2,
    );
  for (const day of s.days) {
    const i = day.day - 1 + first,
      left = 56 + (cw + gap) * (i % 7),
      y = gridY + Math.floor(i / 7) * step + gap,
      ch = step - gap;
    const n = displayValue(day.stats.units, 2),
      settled = day.stats.settled > 0;
    const show = settled && showUnits;
    const fill = !settled
      ? C.emptyCell
      : !showUnits
        ? OG.ink700
        : n > 0
          ? C.winCell
          : n < 0
            ? C.lossCell
            : C.pushCell;
    rect(left, y, cw, ch, fill, 9, settled ? undefined : OG.line);
    txt(
      day.day,
      left + cw / 2,
      y + ch * (show ? 0.31 : 0.5),
      size(21, 24, 29),
      settled ? OG.text : OG.mutedData,
      "data",
      600,
      "center",
    );
    if (show)
      txt(
        formatUnits(n),
        left + cw / 2,
        y + ch * 0.72,
        size(19, 21, 21),
        tone(n),
        "data",
        600,
        "center",
        cw - 8,
      );
  }
  // Place a key only in unused cells, never over dates in a full final week.
  const used = (first + s.days.length) % 7;
  if (showUnits && used > 0 && used <= 2) {
    const y = gridY + (weeks - 0.5) * step + gap / 2;
    /*
     * A break-even day draws its own cell colour, which the key never named.
     * It is named only when the month actually has one, so the common
     * three-key row keeps the approved spacing and a fourth chip never
     * crowds the row for nothing.
     */
    const evens = s.days.some(
      (day) => day.stats.settled > 0 && displayValue(day.stats.units, 2) === 0,
    );
    const keys: [string, string, string][] = [
      ["Positive", C.winCell, OG.win],
      ["Negative", C.lossCell, OG.lossOnTint],
      ...(evens
        ? [["Break even", C.pushCell, OG.push] as [string, string, string]]
        : []),
      ["No results", C.emptyCell, OG.mutedData],
    ];
    const lefts = evens ? [344, 512, 694, 862] : [418, 605, 801];
    for (const [i, [tag, fill, edge]] of keys.entries()) {
      const left = lefts[i]!;
      rect(left, y - 10, 20, 20, fill, 5, edge);
      txt(
        tag,
        left + 34,
        y,
        size(21, 23, 25),
        OG.mutedData,
        "ui",
        600,
        "left",
        970 - left,
      );
    }
  }
  metrics(fields, summaryY, summaryH, 3, size(42, 51, 55));
}

export function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error("PNG export failed."))),
      "image/png",
    ),
  );
}
export function downloadRecap(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
