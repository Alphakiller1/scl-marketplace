import { SCL_BRAND_NAME, SCL_PUBLIC_DOMAIN } from "@/lib/brand";
import { formatPct, formatRecord, formatRoi, formatUnits } from "@/lib/format";
import { drawRecapPhoto, recapPhotoUrl } from "@/lib/recap-artwork";
import { OG } from "@/lib/og/tokens";
import type { RecapData, RecapOptions, RecapSummary } from "@/lib/recaps";

/**
 * The three SCL faces, as canvas font families.
 *
 * The design contract gives every face a job: Barlow Condensed for display
 * headings, Barlow for UI labels, and Inter for the ledger numerals ("numbers
 * are the product"). The graphic used to hardcode Arial / Arial Black, so an
 * export looked nothing like the product it was advertising.
 *
 * `next/font` rewrites each family to a hashed name, so the client resolves
 * the real values from the CSS variables and passes them in. These defaults
 * name the public families first and keep the old stack behind them for any
 * caller that cannot resolve them.
 */
export type RecapFonts = { display: string; ui: string; data: string };
export const RECAP_FONTS: RecapFonts = {
  display: '"Barlow Condensed", "Arial Black", Arial, sans-serif',
  ui: "Barlow, Arial, sans-serif",
  data: "Inter, Arial, sans-serif",
};
type Face = keyof RecapFonts;

/**
 * Only the weights `src/app/layout.tsx` actually loads. Asking for 900 of a
 * family that ships 700 makes the browser synthesise a faux bold, which is
 * exactly the muddy look the brand faces are meant to replace.
 */
const FACE_WEIGHTS: Record<Face, readonly number[]> = {
  display: [600, 700],
  ui: [400, 500, 600, 700],
  data: [500, 600, 700],
};
function snapWeight(face: Face, weight: number) {
  const available = FACE_WEIGHTS[face];
  return (
    [...available].reverse().find((value) => value <= weight) ?? available[0]
  );
}

/** Canvas never fetches a webfont on its own; force the faces we will draw. */
async function loadRecapFonts(fonts: RecapFonts) {
  const faces = typeof document === "undefined" ? null : document.fonts;
  if (!faces?.load) return;
  await Promise.all(
    (Object.keys(FACE_WEIGHTS) as Face[]).flatMap((face) =>
      FACE_WEIGHTS[face].map((weight) =>
        faces.load(`${weight} 64px ${fonts[face]}`).catch(() => []),
      ),
    ),
  );
  await faces.ready;
}

/**
 * The SPORT panel is a 376px box beside 88px numerals. A friendly label like
 * "NCAA Basketball" only fits there by shrinking to a third of its
 * neighbours, so long names fall back to the key the headline already spells
 * out in full.
 */
const PANEL_SPORT: Record<string, string> = {
  ALL: "ALL",
  CROSS_SPORTS: "MULTI",
};
export function panelSportValue(sport: string, label: string): string {
  const key = sport.trim().toUpperCase();
  return PANEL_SPORT[key] ?? (label.length > 9 ? key : label);
}

/**
 * A stat plate, drawn from design tokens rather than the gold plaque artwork
 * the first pass shipped. Gold is not in the SCL system: the contract puts
 * layered ink surfaces behind premium hairlines, with the pink->blue ramp
 * reserved for brand identity. The bevelled plate shape is kept.
 */
function drawPanel(
  context: CanvasRenderingContext2D,
  left: number,
  top: number,
  width: number,
  height: number,
  edge: CanvasGradient | string,
) {
  const bevel = 19;
  context.beginPath();
  context.moveTo(left + bevel, top);
  context.lineTo(left + width - bevel, top);
  context.lineTo(left + width, top + bevel);
  context.lineTo(left + width, top + height - bevel);
  context.lineTo(left + width - bevel, top + height);
  context.lineTo(left + bevel, top + height);
  context.lineTo(left, top + height - bevel);
  context.lineTo(left, top + bevel);
  context.closePath();
  const fill = context.createLinearGradient(0, top, 0, top + height);
  fill.addColorStop(0, OG.card + "f2");
  fill.addColorStop(1, OG.bg + "f7");
  context.fillStyle = fill;
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = edge;
  context.stroke();
}

export const RECAP_DIMENSIONS = {
  portrait: [1080, 1350],
  square: [1080, 1080],
  story: [1080, 1920],
} as const;
function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image(),
      timeout = setTimeout(
        () => reject(Error("Recap image request timed out")),
        10000,
      );
    image.onload = () => {
      clearTimeout(timeout);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timeout);
      reject(Error("Recap image unavailable"));
    };
    image.src = source;
  });
}
// Use the displayed precision for both the sign and the performance color.
function displayValue(value: number, digits: number) {
  return Number(value.toFixed(digits)) || 0;
}

export function recapCaption(
  data: RecapData,
  o: RecapOptions,
  s: RecapSummary,
  sportLabel: string,
) {
  return [
    (o.visible.date
      ? s.title + " recap"
      : o.kind === "calendar"
        ? "Monthly recap"
        : "Performance recap") +
      " — " +
      data.name,
    o.visible.date
      ? `${s.start === "1900-01-01" ? "Career" : s.start} to ${s.end > data.today ? data.today : s.end} (ET)`
      : "",
    o.visible.sport ? sportLabel : "",
    o.visible.record
      ? `${formatRecord(s.stats.wins, s.stats.losses, s.stats.pushes)} W–L${s.stats.pushes ? "–P" : ""}`
      : "",
    o.visible.units ? formatUnits(displayValue(s.stats.units, 2)) + " net" : "",
    o.visible.roi ? formatRoi(displayValue(s.stats.roi, 1)) + " ROI" : "",
    s.coverage,
    data.handle
      ? `https://${SCL_PUBLIC_DOMAIN}/cappers/${encodeURIComponent(data.handle)}`
      : `https://${SCL_PUBLIC_DOMAIN}`,
  ]
    .filter(Boolean)
    .join("\n");
}
/** One renderer drives preview, saved captures, and exports, so they cannot diverge. */
export async function renderRecap(
  canvas: HTMLCanvasElement,
  data: RecapData,
  o: RecapOptions,
  s: RecapSummary,
  sportLabel: string,
  fallbackSvg: string,
  fonts: RecapFonts = RECAP_FONTS,
) {
  const calendar = o.kind === "calendar";
  await loadRecapFonts(fonts);
  const photoUrl = recapPhotoUrl(o.sport, o.visible.sport);
  const neutralUrl = recapPhotoUrl("", false);
  let usedNeutralArtwork = false;
  const plate = calendar
    ? Promise.resolve(null)
    : loadImage(photoUrl).catch(() => {
        usedNeutralArtwork = true;
        return photoUrl === neutralUrl
          ? null
          : loadImage(neutralUrl).catch(() => null);
      });
  let logo: HTMLImageElement,
    usedFallback = !data.avatarUrl;
  const fallback =
    "data:image/svg+xml;charset=utf-8," + encodeURIComponent(fallbackSvg);
  try {
    logo = await loadImage(
      data.avatarUrl
        ? `/_next/image?url=${encodeURIComponent(data.avatarUrl)}&w=256&q=75`
        : fallback,
    );
  } catch {
    usedFallback = true;
    logo = await loadImage(fallback);
  }
  const [width, height] = RECAP_DIMENSIONS[o.format];
  canvas.width = width;
  canvas.height = height;
  const x = canvas.getContext("2d");
  if (!x) throw Error("Your browser cannot render this graphic.");
  const compact = height === 1080;
  /** The wordmark/trophy ramp - the one gradient the design contract allows. */
  const brandRamp = (x0: number, y0: number, x1: number, y1: number) => {
    const ramp = x!.createLinearGradient(x0, y0, x1, y1);
    ramp.addColorStop(0, OG.pink);
    ramp.addColorStop(0.5, OG.pink);
    ramp.addColorStop(1, OG.blue);
    return ramp;
  };
  const photo = await plate;
  if (!calendar) {
    drawRecapPhoto(x, photo, width, height);
    const ribbon = x.createLinearGradient(0, height - 174, 0, height);
    ribbon.addColorStop(0, "#02040c00");
    ribbon.addColorStop(0.45, "#02040cc9");
    ribbon.addColorStop(1, "#02040c");
    x.fillStyle = ribbon;
    x.fillRect(0, height - 174, width, 174);
  }
  if (calendar) {
    x.fillStyle = OG.bg;
    x.fillRect(0, 0, width, height);
    x.fillStyle = OG.card;
    x.beginPath();
    x.roundRect(48, 48, width - 96, height - 70, 32);
    x.fill();
  }
  if (calendar) {
    x.fillStyle = brandRamp(48, 0, width - 48, 0);
    x.fillRect(48, 48, width - 96, 5);
  }
  const fontFor = (size: number, weight: number, face: Face) =>
    `${snapWeight(face, weight)} ${size}px ${fonts[face]}`;

  /**
   * Canvas `maxWidth` condenses glyphs horizontally, which left long labels
   * ("NCAA Basketball" in a 376px panel) squashed to ~60% of their natural
   * width beside undistorted numerals. Step the size down instead, so an
   * oversized string reads smaller rather than stretched. Falls back to the
   * requested size wherever `measureText` is unavailable.
   */
  function fittedSize(
    value: string,
    size: number,
    weight: number,
    max: number,
    face: Face,
  ) {
    const width = (at: number) => {
      x!.font = fontFor(at, weight, face);
      const measured = x!.measureText?.(value)?.width;
      return typeof measured === "number" && Number.isFinite(measured)
        ? measured
        : null;
    };
    const natural = width(size);
    if (natural === null || natural <= max) return size;
    const floor = Math.max(14, Math.round(size * 0.55));
    let fitted = size;
    while (fitted > floor) {
      fitted -= 1;
      const next = width(fitted);
      if (next === null || next <= max) break;
    }
    return fitted;
  }

  function text(
    value: string,
    size: number,
    y: number,
    color: string = OG.text,
    weight = 600,
    align: CanvasTextAlign = "center",
    xx = 540,
    max = 920,
    face: Face = "ui",
    tracked = false,
  ) {
    x!.fillStyle = color;
    x!.textAlign = align;
    if (tracked) x!.letterSpacing = "3px";
    x!.font = fontFor(fittedSize(value, size, weight, max, face), weight, face);
    if (face === "display" || tracked) {
      x!.shadowColor = "#03050dec";
      x!.shadowBlur = 14;
      x!.shadowOffsetY = 4;
    }
    x!.fillText(value, xx, y, max);
    if (tracked) x!.letterSpacing = "0px";
    x!.shadowBlur = 0;
    x!.shadowOffsetY = 0;
  }
  if (calendar) {
    // Month left, year right — the owner's reference calendar reads this way.
    const [monthName = "", monthYear = ""] = o.visible.date
      ? [s.title.replace(/\s+\d{4}$/, ""), s.start.slice(0, 4)]
      : ["Monthly recap", ""];
    text(
      monthName.toUpperCase(),
      46,
      114,
      OG.text,
      700,
      "left",
      86,
      620,
      "display",
    );
    if (monthYear)
      text(monthYear, 28, 112, OG.mutedData, 600, "right", 994, 220, "data");
    if (o.visible.date && s.end > data.today)
      text(
        "THROUGH " + data.today + " · ET",
        17,
        142,
        OG.mutedData,
        600,
        "right",
        994,
        320,
        "data",
      );
  } else {
    const sportTitle =
      o.visible.sport && o.sport !== "ALL" ? sportLabel + " " : "";
    const headline =
      sportTitle + (o.visible.date ? s.title + " recap" : "performance recap");
    const titleY = Math.round(height * 0.071);
    text(
      headline.toUpperCase(),
      compact ? 72 : 90,
      titleY,
      OG.text,
      700,
      "center",
      540,
      950,
      "display",
    );
    if (o.visible.date)
      text(
        (o.period === "all"
          ? `THROUGH ${s.end} · ET`
          : `${s.start} — ${s.end} · ET`) +
          (s.stats.settled ? ` · ${s.stats.settled} PICKS` : ""),
        24,
        titleY + 35,
        OG.text,
        600,
        "center",
        540,
        920,
        "data",
      );
  }
  const logoY = calendar ? (compact ? 125 : 190) : Math.round(height * 0.225);
  const radius = calendar ? 60 : compact ? 93 : 123;
  x.beginPath();
  x.arc(540, logoY, radius, 0, Math.PI * 2);
  x.fillStyle = OG.bg;
  x.fill();
  x.strokeStyle = calendar ? OG.line : OG.text;
  x.lineWidth = calendar ? 2 : 5;
  x.stroke();
  const logoSize = Math.floor(radius * (calendar ? 1.6 : 1.42));
  const scale = Math.min(
    logoSize / logo.naturalWidth,
    logoSize / logo.naturalHeight,
  );
  x.drawImage(
    logo,
    540 - (logo.naturalWidth * scale) / 2,
    logoY - (logo.naturalHeight * scale) / 2,
    logo.naturalWidth * scale,
    logo.naturalHeight * scale,
  );
  if (calendar) {
    text(
      data.name,
      32,
      logoY + 108,
      OG.text,
      700,
      "center",
      540,
      860,
      "display",
    );
    if (data.handle)
      text(
        "@" + data.handle.replace(/^@/, ""),
        20,
        logoY + 145,
        OG.mutedData,
        500,
        "center",
        540,
        860,
      );
  } else {
    text(
      data.name.toUpperCase(),
      compact ? 27 : 33,
      logoY + radius + 37,
      OG.text,
      700,
      "center",
      540,
      860,
      "display",
    );
    if (data.handle)
      text(
        "@" + data.handle.replace(/^@/, ""),
        21,
        logoY + radius + 66,
        OG.mutedData,
        500,
        "center",
        540,
        860,
      );
  }
  function watermark(y: number) {
    if (!calendar) {
      x!.fillStyle = "#07090fe0";
      x!.beginPath();
      x!.roundRect(358, y - 20, 364, 28, 14);
      x!.fill();
    }
    text(
      `SCL · www.${SCL_PUBLIC_DOMAIN}`,
      16,
      y,
      OG.mutedData,
      600,
      "center",
      540,
      340,
      "ui",
      true,
    );
  }
  const units = displayValue(s.stats.units, 2);
  const roi = displayValue(s.stats.roi, 1);
  if (!calendar) {
    // `order` fixes the reading order of the 2x2 grid; `size` lets a word-
    // shaped value start smaller than a numeric one before fitting shrinks it.
    const items: {
      label: string;
      value: string;
      tone: string;
      order: number;
      size: number;
      face: Face;
    }[] = [];
    const numberSize = compact ? 72 : 88;
    if (o.visible.units)
      items.push({
        label: "NET UNITS",
        value: formatUnits(units),
        tone: units > 0 ? OG.win : units < 0 ? OG.loss : OG.text,
        order: 1,
        size: numberSize,
        face: "data",
      });
    if (o.visible.record)
      items.push({
        label: "RECORD · W–L–P",
        value: `${s.stats.wins}–${s.stats.losses}–${s.stats.pushes}`,
        tone: OG.text,
        order: 0,
        size: numberSize,
        face: "data",
      });
    if (o.visible.roi)
      items.push({
        label: "ROI",
        value: formatRoi(roi),
        tone: roi > 0 ? OG.win : roi < 0 ? OG.loss : OG.text,
        order: 3,
        size: numberSize,
        face: "data",
      });
    if (o.visible.sport) {
      /**
       * When the headline already reads "NBA LAST 30 DAYS RECAP" a SPORT
       * panel spends one of four premium slots repeating it. In that case
       * give the slot to win rate, which nothing else on the card carries.
       */
      const named = o.sport !== "ALL" && o.visible.date;
      const winPct = displayValue(s.stats.winPct, 1);
      items.push(
        named
          ? {
              label: "WIN RATE",
              value: s.stats.wins + s.stats.losses ? formatPct(winPct) : "--",
              tone: OG.text,
              order: 2,
              size: compact ? 66 : 80,
              face: "data" as const,
            }
          : {
              label: "SPORT",
              value: panelSportValue(o.sport, sportLabel),
              tone: OG.text,
              order: 2,
              size: compact ? 54 : 68,
              face: "display" as const,
            },
      );
    }
    const start = Math.round(height * 0.415),
      step = Math.round(height * 0.164);
    watermark(start - 15);
    items.sort((a, b) => a.order - b.order);
    items.forEach((item, i) => {
      const cx =
          items.length % 2 && i === items.length - 1 ? 540 : i % 2 ? 780 : 300,
        yy = start + Math.floor(i / 2) * step;
      const panelTop = yy + 4;
      const panelHeight = step - 20;
      drawPanel(
        x,
        cx - 214,
        panelTop,
        428,
        panelHeight,
        brandRamp(cx - 214, panelTop, cx + 214, panelTop + panelHeight),
      );
      text(
        item.label,
        20,
        yy + Math.round(step * 0.265),
        OG.pinkText,
        600,
        "center",
        cx,
        394,
        "ui",
        true,
      );
      text(
        item.value,
        item.size,
        yy + Math.round(step * 0.74),
        item.tone,
        700,
        "center",
        cx,
        376,
        item.face,
      );
    });
    if (!s.stats.settled)
      text(
        "No settled results for this selection",
        25,
        height - 156,
        OG.mutedData,
      );
  } else {
    if (o.visible.sport)
      text(
        sportLabel,
        22,
        logoY + 190,
        OG.pinkText,
        600,
        "center",
        540,
        820,
        "ui",
        true,
      );
    const first = new Date(s.start + "T12:00:00Z").getUTCDay(),
      weeks = Math.ceil((first + s.days.length) / 7);
    /**
     * The grid is sized to the canvas instead of to fixed constants. Fixed
     * steps left a six-week square month clearing the footer by 25px while a
     * four-week story month left 824px of dead space below it. Fill the room
     * up to a cap that keeps cells close to their 112px width, then split what
     * is left evenly above and below so the block sits centred rather than
     * stacked at the top.
     */
    const maxStep = compact ? 78 : 118,
      minStep = compact ? 56 : 80,
      gridGap = compact ? 40 : 50,
      valueGap = compact ? 42 : 52,
      footerGap = compact ? 44 : 56,
      headRoom = o.visible.sport ? 232 : 198,
      limit = height - 119 - footerGap,
      headTop = logoY + headRoom,
      room = limit - valueGap - gridGap - (headTop + 27),
      step = Math.max(minStep, Math.min(maxStep, Math.floor(room / weeks))),
      cellH = Math.round(step * 0.89),
      gridHeight = weeks * step,
      slack = Math.max(
        0,
        limit - (headTop + 27 + gridHeight + gridGap + valueGap),
      ),
      start = headTop + Math.round(slack / 2);
    watermark(start - 26);
    ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].forEach((day, i) =>
      text(
        day,
        16,
        start,
        OG.muted,
        600,
        "center",
        150 + i * 130,
        110,
        "ui",
        true,
      ),
    );
    for (const day of s.days) {
      const index = first + day.day - 1,
        cx = 150 + (index % 7) * 130,
        yy = start + 27 + Math.floor(index / 7) * step,
        n = displayValue(day.stats.units, 2);
      x.fillStyle =
        o.visible.units && day.stats.settled
          ? n > 0
            ? OG.win + "33"
            : n < 0
              ? OG.loss + "33"
              : OG.line
          : OG.bg;
      x.beginPath();
      x.roundRect(cx - 56, yy, 112, cellH, 12);
      x.fill();
      text(
        String(day.day),
        22,
        yy + Math.round(cellH * 0.35),
        OG.mutedData,
        500,
        "center",
        cx,
        100,
        "data",
      );
      if (day.stats.settled && o.visible.units)
        text(
          formatUnits(n),
          compact ? 19 : 21,
          yy + Math.round(cellH * 0.74),
          n > 0 ? OG.win : n < 0 ? OG.loss : OG.text,
          700,
          "center",
          cx,
          106,
          "data",
        );
    }
    // Labelled columns, as on the reference calendar — not one run-on line.
    const summary: { label: string; value: string; tone: string }[] = [];
    if (o.visible.record)
      summary.push({
        label: "RECORD",
        value: `${s.stats.wins}–${s.stats.losses}–${s.stats.pushes}`,
        tone: OG.text,
      });
    if (o.visible.units)
      summary.push({
        label: "NET UNITS",
        value: formatUnits(units),
        tone: units > 0 ? OG.win : units < 0 ? OG.loss : OG.text,
      });
    if (o.visible.roi)
      summary.push({
        label: "ROI",
        value: formatRoi(roi),
        tone: roi > 0 ? OG.win : roi < 0 ? OG.loss : OG.text,
      });
    const labelY = start + 27 + gridHeight + gridGap,
      valueY = labelY + valueGap,
      column = Math.min(300, Math.floor(920 / Math.max(1, summary.length)));
    if (!s.stats.settled)
      text("No settled results this month", 23, valueY, OG.mutedData);
    else
      summary.forEach((item, i) => {
        const cx = Math.round(540 + (i - (summary.length - 1) / 2) * column);
        text(
          item.label,
          compact ? 16 : 18,
          labelY,
          OG.pinkText,
          600,
          "center",
          cx,
          column - 24,
          "ui",
          true,
        );
        text(
          item.value,
          compact ? 42 : 50,
          valueY,
          item.tone,
          700,
          "center",
          cx,
          column - 24,
          "data",
        );
      });
  }
  const footerSmallTextSize = 19;
  const includesImportedTotals =
    !calendar && o.period === "all" && data.hasLegacy;
  /**
   * Trust is the product, so verification gets the badge treatment the design
   * contract asks for rather than a line of small grey text: a tinted pill
   * with a drawn check, sitting above the wordmark it qualifies.
   */
  const trustLabel = includesImportedTotals
    ? s.coverage
    : s.independentlyVerified
      ? "Independently verified at"
      : "Results tracked at";
  const trustY = height - 119;
  if (s.independentlyVerified && !includesImportedTotals) {
    x.font = `600 ${footerSmallTextSize}px ${fonts.ui}`;
    const labelWidth = x.measureText?.(trustLabel)?.width ?? 240;
    const padded = (Number.isFinite(labelWidth) ? labelWidth : 240) + 60;
    const left = 540 - padded / 2;
    x.beginPath();
    x.roundRect(left, trustY - 21, padded, 30, 15);
    x.fillStyle = OG.win + "24";
    x.fill();
    x.lineWidth = 1.5;
    x.strokeStyle = OG.win + "7a";
    x.stroke();
    // A drawn check, so the mark never depends on a font's glyph coverage.
    const tick = left + 19;
    x.beginPath();
    x.moveTo(tick - 5, trustY - 7);
    x.lineTo(tick - 1, trustY - 3);
    x.lineTo(tick + 6, trustY - 12);
    x.lineWidth = 2.5;
    x.lineCap = "round";
    x.lineJoin = "round";
    x.strokeStyle = OG.win;
    x.stroke();
    text(
      trustLabel,
      footerSmallTextSize,
      trustY,
      OG.win,
      600,
      "center",
      540 + 13,
      920,
    );
  } else text(trustLabel, footerSmallTextSize, trustY, OG.mutedData, 500);
  text(
    SCL_BRAND_NAME.toUpperCase(),
    calendar ? 24 : 32,
    height - 86,
    OG.text,
    700,
    "center",
    540,
    920,
    "display",
    true,
  );
  text(
    `www.${SCL_PUBLIC_DOMAIN}`,
    footerSmallTextSize,
    height - 58,
    calendar ? OG.mutedData : OG.text,
    500,
  );
  text(
    "Historical SCL-tracked results. Past performance does not guarantee future results.",
    16,
    height - 30,
    OG.muted,
    400,
  );
  return {
    usedFallback,
    artworkFallback: !calendar && (usedNeutralArtwork || !photo),
  };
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
