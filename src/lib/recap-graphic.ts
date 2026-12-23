import {
  SCL_BRAND_NAME,
  SCL_PUBLIC_DOMAIN,
  SCL_RECAP_PITCH,
} from "@/lib/brand";
import { formatPct, formatRecord, formatRoi, formatUnits } from "@/lib/format";
import { drawRecapPhoto, recapPhotoUrl } from "@/lib/recap-artwork";
import { OG, RECAP_CALENDAR } from "@/lib/og/tokens";
import {
  RECAP_PERIOD_WINDOW,
  type RecapData,
  type RecapOptions,
  type RecapSummary,
} from "@/lib/recaps";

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
export type Face = keyof RecapFonts;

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
export function snapWeight(face: Face, weight: number) {
  const available = FACE_WEIGHTS[face];
  return (
    [...available].reverse().find((value) => value <= weight) ?? available[0]
  );
}

/** Canvas never fetches a webfont on its own; force the faces we will draw. */
export async function loadRecapFonts(fonts: RecapFonts) {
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
 * The capper identity plate, mirroring `CapperAvatar` on the site: a
 * rounded square with object-cover, and initials on a hue-seeded tile when
 * there is no logo. The first pass fitted the whole image inside a circle,
 * so any banner-shaped logo - which is most of them - sat letterboxed in a
 * round frame with its own background showing as a box.
 */
export function avatarInitials(name: string): string {
  return (
    name
      .replace(/^@/, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase() || "SCL"
  );
}
export function avatarHue(seed: string): number {
  let hash = 0;
  for (const character of seed.trim().toLowerCase() || "scl")
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash % 360;
}
/** oklch() is resolved here so the tile matches CSS in every canvas. */
export function oklch(
  lightness: number,
  chroma: number,
  hueDeg: number,
): string {
  const hue = (hueDeg * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channel = (value: number) => {
    const encoded =
      value <= 0.0031308
        ? 12.92 * value
        : 1.055 * Math.pow(Math.max(value, 0), 1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, encoded)) * 255);
  };
  return `rgb(${channel(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short)}, ${channel(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short)}, ${channel(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short)})`;
}

/**
 * A stat plate, drawn from design tokens rather than the gold plaque artwork
 * the first pass shipped. Gold is not in the SCL system: the contract puts
 * layered ink surfaces behind premium hairlines, with the pink->blue ramp
 * reserved for brand identity. The bevelled plate shape is kept.
 */
const MONTH_ABBR = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];
/**
 * "AS OF NOV 30, 2026" from an ET slate day.
 *
 * The owner asked for this so a capper cannot repost a months-old recap as
 * though it were current: the graphic now states the day it was generated.
 */
export function asOfLabel(today: string): string {
  const [year, month, day] = today.split("-");
  const name = MONTH_ABBR[Number(month) - 1];
  if (!name || !year || !day) return "";
  return `AS OF ${name} ${Number(day)}, ${year}`;
}
export function drawPanel(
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

/**
 * The neon trophy, drawn into any rectangle.
 *
 * Lifted out of the capper calendar's closure so the admin recaps can put the
 * same sign behind their board and their podium cards — the owners asked for
 * one trophy across the product, not a second one that merely resembles it.
 * The path is authored on a 120x120 grid and scaled, so it keeps its
 * proportions at any size.
 *
 * `strength` scales every stroke's opacity together. The calendar draws it at
 * 1; behind a table of figures it has to drop far enough that the numbers
 * stay the brightest thing on the canvas.
 */
export function drawNeonTrophy(
  x: CanvasRenderingContext2D,
  left: number,
  top: number,
  trophyWidth: number,
  trophyHeight: number,
  strength = 1,
) {
  const px = (value: number) => left + (value * trophyWidth) / 120;
  const py = (value: number) => top + (value * trophyHeight) / 120;
  const stops = ["#19bcff", "#5680ff", "#aa49ff", "#ff39d1", "#f81aa8"];
  const gradient = x.createLinearGradient(left, 0, left + trophyWidth, 0);
  stops.forEach((color, index) => gradient.addColorStop(index / 4, color));

  x.save();
  x.lineCap = "round";
  x.lineJoin = "round";
  const move = (a: number, b: number) => x.moveTo(px(a), py(b));
  const line = (a: number, b: number) => x.lineTo(px(a), py(b));
  const curve = (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ) => x.bezierCurveTo(px(a), py(b), px(c), py(d), px(e), py(f));
  x.beginPath();
  // Crown scallops join a curved band with five jeweled tips.
  move(30, 24);
  line(19, 10);
  curve(29, 17, 40, 24, 38, 7);
  curve(44, 19, 55, 21, 60, 2);
  curve(65, 21, 76, 19, 82, 7);
  curve(80, 24, 91, 17, 101, 10);
  line(90, 24);
  curve(73, 18, 47, 18, 30, 24);
  // The tapered cup has two swept handles and a narrow stem.
  move(30, 24);
  curve(28, 42, 40, 63, 55, 75);
  curve(58, 78, 57, 96, 40, 109);
  move(90, 24);
  curve(92, 42, 80, 63, 65, 75);
  curve(62, 78, 63, 96, 80, 109);
  move(30, 39);
  curve(23, 37, 19, 35, 18, 30);
  line(1, 30);
  curve(4, 46, 18, 59, 41, 61);
  move(90, 39);
  curve(97, 37, 101, 35, 102, 30);
  line(119, 30);
  curve(116, 46, 102, 59, 79, 61);
  // The two tiers of the plinth share the same luminous baseline.
  move(31, 109);
  line(89, 109);
  line(96, 115);
  line(24, 115);
  x.closePath();
  move(24, 115);
  line(21, 115);
  line(13, 120);
  line(107, 120);
  line(99, 115);
  line(96, 115);

  x.strokeStyle = gradient;
  x.shadowColor = "#9517ee";
  x.globalAlpha = 0.37 * strength;
  x.shadowBlur = 30;
  x.lineWidth = 16;
  x.stroke();
  x.globalAlpha = 0.93 * strength;
  x.shadowBlur = 16;
  x.lineWidth = 6;
  x.stroke();
  x.shadowBlur = 0;
  x.globalAlpha = 0.58 * strength;
  x.strokeStyle = "#fff1ff";
  x.lineWidth = 2;
  x.stroke();

  for (const [tipX, tipY, color] of [
    [19, 10, stops[1]],
    [38, 7, stops[2]],
    [60, 2, stops[3]],
    [82, 7, stops[3]],
    [101, 10, stops[4]],
  ] as const) {
    x.beginPath();
    x.arc(px(tipX), py(tipY), 11, 0, Math.PI * 2);
    x.fillStyle = color;
    x.shadowColor = color;
    x.shadowBlur = 23;
    x.globalAlpha = 0.95 * strength;
    x.fill();
  }
  x.restore();
  x.restore();
}

export const RECAP_DIMENSIONS = {
  portrait: [1080, 1350],
  square: [1080, 1080],
  story: [1080, 1920],
} as const;
/**
 * The surface a recap draws on.
 *
 * Structural, not `HTMLCanvasElement`, because the same drawing code now runs
 * twice: in the studio against the browser's canvas, and on the server against
 * a native one, so a scheduled post is the identical graphic rather than a
 * second implementation that drifts from it.
 */
export type RecapCanvas = {
  width: number;
  height: number;
  getContext(contextId: "2d"): CanvasRenderingContext2D | null;
};

/**
 * A loaded image, as the drawing code uses it: intrinsic size plus a source
 * `drawImage` accepts. Declared as the DOM type because that is what the
 * studio passes and what every call site here reads (`naturalWidth`). A
 * server canvas supplies a native image that matches it at runtime; the one
 * cast that asserts so lives in the server renderer, not in this file.
 */
export type RecapImage = HTMLImageElement;

type RecapImageLoader = (source: string) => Promise<RecapImage>;
let imageLoader: RecapImageLoader | null = null;

/**
 * Point avatar loading at something other than the DOM.
 *
 * A server render has no `Image`, and the avatar URLs the drawing code builds
 * are site-relative (`/_next/image?...`), which only a browser can resolve.
 * The server renderer installs a loader that resolves them against the public
 * origin and decodes the bytes itself.
 */
export function setRecapImageLoader(loader: RecapImageLoader | null) {
  imageLoader = loader;
}

export function loadRecapImage(source: string): Promise<RecapImage> {
  if (imageLoader) return imageLoader(source);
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
const loadImage = loadRecapImage;
// Use the displayed precision for both the sign and the performance color.
function displayValue(value: number, digits: number) {
  return Number(value.toFixed(digits)) || 0;
}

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
/** One renderer drives preview, saved captures, and exports, so they cannot diverge. */
export async function renderRecap(
  canvas: HTMLCanvasElement,
  data: RecapData,
  o: RecapOptions,
  s: RecapSummary,
  sportLabel: string,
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
  let logo: HTMLImageElement | null = null;
  let usedFallback = !data.avatarUrl;
  if (data.avatarUrl)
    try {
      logo = await loadImage(
        `/_next/image?url=${encodeURIComponent(data.avatarUrl)}&w=256&q=75`,
      );
    } catch {
      usedFallback = true;
    }
  const [width, height] = RECAP_DIMENSIONS[o.format];
  canvas.width = width;
  canvas.height = height;
  const x = canvas.getContext("2d");
  if (!x) throw Error("Your browser cannot render this graphic.");
  const compact = height === 1080;
  const titleSize = compact ? 72 : 90;
  const dateSize = compact ? 26 : 29;
  const logoY = calendar
    ? compact
      ? 125
      : 190
    : Math.round(height * (compact ? 0.21 : 0.225));
  /** The wordmark/trophy ramp - the one gradient the design contract allows. */
  const brandRamp = (x0: number, y0: number, x1: number, y1: number) => {
    const ramp = x!.createLinearGradient(x0, y0, x1, y1);
    ramp.addColorStop(0, OG.pink);
    ramp.addColorStop(0.5, OG.pink);
    ramp.addColorStop(1, OG.blue);
    return ramp;
  };
  const fontFor = (size: number, weight: number, face: Face) =>
    `${snapWeight(face, weight)} ${size}px ${fonts[face]}`;
  function calendarGrid() {
    const first = new Date(s.start + "T12:00:00Z").getUTCDay(),
      weeks = Math.ceil((first + s.days.length) / 7);
    const maxStep = compact ? 78 : 118,
      minStep = compact ? 56 : 80,
      gridGap = compact ? 40 : 50,
      valueGap = compact ? 42 : 52,
      footerGap = compact ? 44 : 56,
      headRoom = o.visible.sport ? 274 : 230,
      limit = height - 86 - footerGap,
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
    const labelY = start + 27 + gridHeight + gridGap;
    const valueY = labelY + valueGap;
    return { first, step, cellH, start, labelY, valueY };
  }
  const monthGrid = calendar ? calendarGrid() : null;
  const photo = await plate;
  if (!calendar) {
    drawRecapPhoto(x, photo, width, height);
    const ribbon = x.createLinearGradient(0, height - 174, 0, height);
    ribbon.addColorStop(0, "#02040c00");
    ribbon.addColorStop(0.45, "#02040cc9");
    ribbon.addColorStop(1, "#02040c");
    x.fillStyle = ribbon;
    x.fillRect(0, height - 174, width, 174);
    drawBackgroundWatermark();
  }
  if (monthGrid) {
    x.fillStyle = OG.bg;
    x.fillRect(0, 0, width, height);
    x.save();
    x.beginPath();
    x.roundRect(48, 48, width - 96, height - 70, 32);
    x.clip();
    x.fillStyle = RECAP_CALENDAR.backdrop;
    x.fillRect(48, 48, width - 96, height - 70);
    drawBackgroundWatermark();
    // Continue the trophy through the grid, with the diagonal lettering
    // covered throughout the dates and monthly totals.
    const panelTop = monthGrid.start - 34;
    x.fillStyle = RECAP_CALENDAR.backdrop;
    x.beginPath();
    x.roundRect(
      68,
      panelTop,
      width - 136,
      monthGrid.valueY + 22 - panelTop,
      20,
    );
    x.fill();
    drawCalendarTrophy(91, monthGrid.labelY - 36);
    x.restore();
    x.beginPath();
    x.roundRect(48, 48, width - 96, height - 70, 32);
    x.strokeStyle = RECAP_CALENDAR.outline;
    x.lineWidth = 2;
    x.stroke();
  }

  function drawBackgroundWatermark() {
    // Paint behind the identity, results and footer in every exported format.
    const label = SCL_BRAND_NAME.toUpperCase();
    const rowSpacing = 164;
    const columnSpacing = 740;
    const reach = Math.hypot(width, height) / 2;
    const rows = Math.ceil(reach / rowSpacing);
    const columns = Math.ceil(reach / columnSpacing);

    x!.save();
    x!.translate(width / 2, height / 2);
    x!.rotate(-Math.PI / 7);
    x!.font = fontFor(36, 700, "ui");
    x!.letterSpacing = "3px";
    x!.textAlign = "center";
    x!.textBaseline = "middle";
    x!.lineWidth = 2;
    x!.strokeStyle = "#07090f55";
    x!.fillStyle = calendar ? "#edf1f72b" : "#edf1f73b";

    for (let row = -rows; row <= rows; row++) {
      const offset = row % 2 === 0 ? 0 : columnSpacing / 2;
      for (let column = -columns; column <= columns; column++) {
        const left = column * columnSpacing + offset;
        const top = row * rowSpacing;
        x!.strokeText(label, left, top, columnSpacing - 60);
        x!.fillText(label, left, top, columnSpacing - 60);
      }
    }
    x!.restore();
  }
  if (calendar) {
    x.fillStyle = brandRamp(48, 0, width - 48, 0);
    x.fillRect(48, 48, width - 96, 5);
  }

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
    if (!calendar && (face === "display" || tracked)) {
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
    const monthName = s.title.replace(/\s+\d{4}$/, ""),
      monthYear = s.start.slice(0, 4);
    text(
      monthName.toUpperCase(),
      titleSize,
      132,
      OG.text,
      700,
      "left",
      86,
      360,
      "display",
    );
    text(monthYear, 36, 112, OG.text, 600, "right", 994, 220, "data");
    text(
      asOfLabel(data.today),
      dateSize,
      151,
      OG.text,
      600,
      "right",
      994,
      310,
      "ui",
      true,
    );
  } else {
    const sportTitle =
      o.visible.sport && o.sport !== "ALL" ? sportLabel + " " : "";
    const titleY = Math.round(height * 0.071);
    text(
      (sportTitle + s.title + " recap").toUpperCase(),
      titleSize,
      titleY,
      OG.text,
      700,
      "center",
      540,
      950,
      "display",
    );
    // The owner asked the card to state when it was made, so a months-old
    // recap cannot be reposted as though it were current.
    text(
      asOfLabel(data.today),
      dateSize,
      titleY + (compact ? 40 : 46),
      OG.text,
      600,
      "center",
      540,
      900,
      "ui",
      true,
    );
  }
  /**
   * A square canvas has the least room between the identity block and the
   * stats, and at 0.225 the watermark chip came within 5px of the handle.
   */
  /**
   * The plate takes the logo's own shape, capped at 2.4:1 — a square logo gets
   * a square plate, a banner logo a wider one — so neither is letterboxed into
   * a frame it does not fit nor cropped to fit one. Only a logo wider than the
   * cap is cropped, and then from a shape it already overflows.
   *
   * Two rules keep a wide logo from wrecking the card. The plate holds its AREA
   * (side / √aspect by side × √aspect), so a banner reads at the same weight as
   * a square avatar instead of 2.4x it. And it hangs from a FIXED baseline, so
   * the name, handle, and everything below them sit in the same place whatever
   * shape the capper uploaded.
   */
  const plateSide = (calendar ? 60 : compact ? 93 : 123) * 2;
  const plateAspect = logo
    ? Math.min(2.4, Math.max(1, logo.naturalWidth / logo.naturalHeight))
    : 1;
  const plateScale = Math.sqrt(plateAspect);
  const badgeHeight = Math.round(plateSide / plateScale);
  const badgeWidth = Math.round(plateSide * plateScale);
  const badgeLeft = 540 - badgeWidth / 2;
  const badgeTop = logoY + plateSide / 2 - badgeHeight;
  const badgeMiddle = badgeTop + badgeHeight / 2;
  const badgeRadius = Math.round(Math.min(badgeHeight, badgeWidth) * 0.18);
  const badgePath = () => {
    x!.beginPath();
    x!.roundRect(badgeLeft, badgeTop, badgeWidth, badgeHeight, badgeRadius);
  };
  badgePath();
  x.fillStyle = logo
    ? OG.bg
    : // Seeded from the name, exactly as CapperAvatar does, so a capper's
      // tile is the same colour here as on their profile. Lightness and
      // chroma track --avatar-start-lightness / --avatar-chroma (dark).
      oklch(0.38, 0.06, avatarHue(data.name));
  x.fill();
  if (logo) {
    // object-cover against the shaped plate, so nothing is letterboxed.
    x.save();
    x.clip();
    const cover = Math.max(
      badgeWidth / logo.naturalWidth,
      badgeHeight / logo.naturalHeight,
    );
    const drawWidth = logo.naturalWidth * cover;
    const drawHeight = logo.naturalHeight * cover;
    x.drawImage(
      logo,
      540 - drawWidth / 2,
      badgeMiddle - drawHeight / 2,
      drawWidth,
      drawHeight,
    );
    x.restore();
  } else {
    text(
      avatarInitials(data.name),
      Math.round(badgeHeight * 0.4),
      badgeMiddle + Math.round(badgeHeight * 0.145),
      "#ffffff",
      700,
      "center",
      540,
      badgeWidth - 24,
      "display",
    );
  }
  badgePath();
  x.strokeStyle = calendar ? OG.line : "#ffffff59";
  x.lineWidth = calendar ? 2 : 3;
  x.stroke();
  if (calendar) {
    x.save();
    x.translate(width / 2, logoY + 114);
    x.scale((width - 136) / 2, 86);
    const identityShade = x.createRadialGradient(0, 0, 0.45, 0, 0, 1);
    identityShade.addColorStop(0, RECAP_CALENDAR.backdrop + "F2");
    identityShade.addColorStop(1, RECAP_CALENDAR.backdrop + "00");
    x.fillStyle = identityShade;
    x.fillRect(-1, -1, 2, 2);
    x.restore();
    text(
      data.name.toUpperCase(),
      compact ? 42 : 46,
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
        compact ? 34 : 36,
        logoY + 148,
        OG.text,
        600,
        "center",
        540,
        860,
      );
  } else {
    text(
      data.name.toUpperCase(),
      compact ? 27 : 33,
      logoY + plateSide / 2 + 37,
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
        logoY + plateSide / 2 + 66,
        OG.mutedData,
        500,
        "center",
        540,
        860,
      );
  }
  /** The oversized neon sign runs from the crown behind the capper to the
   * stepped plinth just above the monthly totals. Opaque date tiles sit on top. */
  function drawCalendarTrophy(top: number, bottom: number) {
    const left = width * 0.14;
    drawNeonTrophy(x!, left, top, width - left * 2, bottom - top);
  }
  /** Centered brand line with a hairline rule on each side. */
  function brandWatermark(y: number) {
    const name = SCL_BRAND_NAME.toUpperCase(),
      size = 20;
    x!.save();
    // Measured in the exact face and tracking the line is drawn in, so the
    // rules meet the text rather than guessing at its width.
    x!.letterSpacing = "3px";
    x!.font = fontFor(size, 700, "ui");
    const measured = x!.measureText?.(name)?.width,
      half =
        (typeof measured === "number" && Number.isFinite(measured)
          ? Math.min(560, measured)
          : 420) / 2;
    x!.letterSpacing = "0px";
    if (!calendar) {
      /**
       * A soft band, not the old chip. The reference carries no pill, but
       * the line still has to clear whatever photograph sits under it; a
       * gradient with no hard edge shades the type without drawing a box.
       */
      const reach = half + 190,
        band = x!.createLinearGradient(540 - reach, 0, 540 + reach, 0);
      band.addColorStop(0, "#04070f00");
      band.addColorStop(0.5, "#04070fcc");
      band.addColorStop(1, "#04070f00");
      x!.fillStyle = band;
      x!.fillRect(540 - reach, y - 27, reach * 2, 40);
    }
    x!.strokeStyle = OG.line;
    x!.lineWidth = 1;
    for (const [from, to] of [
      [540 - half - 112, 540 - half - 20],
      [540 + half + 20, 540 + half + 112],
    ] as const) {
      x!.beginPath();
      x!.moveTo(from, y - 7);
      x!.lineTo(to, y - 7);
      x!.stroke();
    }
    x!.restore();
    text(name, size, y, OG.mutedData, 700, "center", 540, 600, "ui", true);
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
    /**
     * Owner feedback: the four figures should read larger. They are set to a
     * single shared size - the largest at which the longest of them still
     * fits - rather than each shrinking on its own, so a long record cannot
     * leave the panels mismatched. The panel itself widened from 428 to 452
     * to buy that size back.
     */
    const panelWidth = 470,
      valueRoom = panelWidth - 30;
    const numberSize = compact ? 86 : 104;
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
        // Pushes are shown only when there are any, exactly as
        // `formatRecord` does everywhere else in the product. Always
        // printing "–0" cost the whole grid two characters of type size.
        label: `RECORD · W–L${s.stats.pushes ? "–P" : ""}`,
        value: `${s.stats.wins}–${s.stats.losses}${s.stats.pushes ? "–" + s.stats.pushes : ""}`,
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
       * A SPORT panel spends one of four premium slots on a word the card
       * already carries: the headline reads "NBA LAST 30 DAYS RECAP" whenever
       * a sport is chosen, and reads "ALL" otherwise, which is not a result.
       * The slot goes to win rate, the one figure nothing else here shows.
       */
      const winPct = displayValue(s.stats.winPct, 1);
      items.push({
        label: "WIN RATE",
        value: s.stats.wins + s.stats.losses ? formatPct(winPct) : "--",
        tone: OG.text,
        order: 2,
        size: numberSize,
        face: "data" as const,
      });
    }
    const start = Math.round(height * 0.415),
      step = Math.round(height * 0.164);
    brandWatermark(start - 15);
    items.sort((a, b) => a.order - b.order);
    const sharedValueSize = items.reduce(
      (at, item) =>
        Math.min(
          at,
          fittedSize(item.value, item.size, 700, valueRoom, item.face),
        ),
      numberSize,
    );
    /**
     * A row of the grid is a share of the canvas, which on a 1920 story left
     * each panel 295px tall around two short lines of type - a hollow box.
     * Cap the panel and spend the surplus on the gap between rows instead,
     * then recentre the block so it still sits where the artwork expects it.
     * Portrait and square have no surplus, so for them this changes nothing.
     */
    const rows = Math.ceil(items.length / 2),
      panelHeight = Math.min(step - 20, compact ? 190 : 228),
      rowGap = Math.min(step - panelHeight, compact ? 24 : 32),
      rowStep = panelHeight + rowGap,
      blockTop =
        start + Math.round((step * rows - 20 - (rowStep * rows - rowGap)) / 2);
    items.forEach((item, i) => {
      const cx =
          items.length % 2 && i === items.length - 1 ? 540 : i % 2 ? 789 : 291,
        yy = blockTop + Math.floor(i / 2) * rowStep;
      const panelTop = yy + 4;
      const half = panelWidth / 2;
      drawPanel(
        x,
        cx - half,
        panelTop,
        panelWidth,
        panelHeight,
        brandRamp(cx - half, panelTop, cx + half, panelTop + panelHeight),
      );
      /**
       * Centre the label and value as one block. Fractions of the row drifted
       * them 100px apart on a 1920 story canvas, so the panel read as two
       * stranded lines instead of a stat with its caption.
       */
      const labelCap = 18,
        pairGap = 20,
        valueCap = Math.round(sharedValueSize * 0.72),
        pairTop =
          panelTop +
          Math.round((panelHeight - (labelCap + pairGap + valueCap)) / 2);
      text(
        item.label,
        26,
        pairTop + labelCap,
        OG.pinkText,
        600,
        "center",
        cx,
        valueRoom,
        "ui",
        true,
      );
      text(
        item.value,
        sharedValueSize,
        pairTop + labelCap + pairGap + valueCap,
        item.tone,
        700,
        "center",
        cx,
        valueRoom,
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
    brandWatermark(logoY + 188);
    if (o.visible.sport)
      text(
        sportLabel,
        22,
        logoY + 232,
        OG.pinkText,
        600,
        "center",
        540,
        820,
        "ui",
        true,
      );
    const { first, step, cellH, start, labelY, valueY } = monthGrid!;
    ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].forEach((day, i) =>
      text(
        day,
        20,
        start,
        OG.mutedData,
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
            ? RECAP_CALENDAR.winCell
            : n < 0
              ? RECAP_CALENDAR.lossCell
              : RECAP_CALENDAR.pushCell
          : RECAP_CALENDAR.emptyCell;
      x.beginPath();
      x.roundRect(cx - 56, yy, 112, cellH, 12);
      x.fill();
      if (!day.stats.settled || !o.visible.units) {
        x.lineWidth = 1;
        x.strokeStyle = RECAP_CALENDAR.outline;
        x.stroke();
      }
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
          n > 0 ? OG.win : n < 0 ? OG.lossOnTint : OG.text,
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
        label: `RECORD · W–L${s.stats.pushes ? "–P" : ""}`,
        value: `${s.stats.wins}–${s.stats.losses}${s.stats.pushes ? "–" + s.stats.pushes : ""}`,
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
    const valueSize = compact ? 50 : 60,
      gutter = 18;
    /**
     * Columns are proportional to what they hold, not equal slices.
     *
     * Sizing each column to its content lets a long record keep the same
     * fitted font size as units and ROI.
     */
    const natural = summary.map((item) => {
      x!.font = fontFor(valueSize, 700, "data");
      const measured = x!.measureText?.(item.value)?.width;
      return typeof measured === "number" &&
        Number.isFinite(measured) &&
        measured > 0
        ? measured
        : item.value.length * valueSize * 0.56;
    });
    // Bounded by the card, not the canvas: a block laid out to 1000px ran
    // its last column past the card's right edge.
    const block = width - 136,
      columnRoom = block - gutter * Math.max(1, summary.length),
      total = natural.reduce((sum, at) => sum + at, 0) || 1,
      widths = natural.map((at) => (at / total) * columnRoom),
      sharedSize = summary.reduce(
        (at, item, i) =>
          Math.min(
            at,
            fittedSize(item.value, valueSize, 700, widths[i]!, "data"),
          ),
        valueSize,
      );
    if (!s.stats.settled)
      text("No settled results this month", 23, valueY, OG.mutedData);
    else {
      let cursor = (width - block) / 2;
      summary.forEach((item, i) => {
        const span = widths[i]!,
          cx = Math.round(cursor + gutter / 2 + span / 2);
        cursor += span + gutter;
        text(
          item.label,
          compact ? 19 : 22,
          labelY,
          OG.pinkText,
          600,
          "center",
          cx,
          span,
          "ui",
          true,
        );
        text(
          item.value,
          sharedSize,
          valueY,
          item.tone,
          700,
          "center",
          cx,
          span,
          "data",
        );
      });
    }
  }
  const includesImportedTotals =
    !calendar && o.period === "all" && data.hasLegacy;
  const trustLabel = includesImportedTotals
    ? s.coverage
    : s.independentlyVerified
      ? "Independently verified at"
      : "Results tracked at";
  const url = `www.${SCL_PUBLIC_DOMAIN}`;
  const trustY = height - (calendar ? 78 : 62);
  /**
   * An all-time recap carrying imported totals discloses that on a line of
   * its own, so its band has to start higher - otherwise the note lands on
   * the ramp, where the ink is still translucent over the photograph.
   */
  const bandTop = height - (includesImportedTotals ? 126 : 96);
  if (!calendar) {
    /**
     * A band under the footer. Contrast was already passing here (the artwork
     * bottoms out near black, so the fine print measured 5.7:1), so this is
     * composition, not a legibility fix: the ramp lands the photograph on
     * brand ink and gives the trust line and the fine print one base to sit
     * on. The band is shallower than it was, because the footer is now two
     * lines rather than four and a taller one only ate artwork.
     */
    const scrimTop = bandTop - 100;
    const scrim = x.createLinearGradient(0, scrimTop, 0, bandTop);
    scrim.addColorStop(0, "#07090F00");
    scrim.addColorStop(0.55, "#07090Fbf");
    scrim.addColorStop(1, "#07090Fef");
    x.fillStyle = scrim;
    x.fillRect(0, scrimTop, 1080, bandTop - scrimTop);
    x.fillStyle = "#07090Fef";
    x.fillRect(0, bandTop, 1080, height - bandTop);
  }
  /**
   * One centred line, not four. The wordmark used to sit between the trust
   * label and the URL, which broke a single sentence - "Independently
   * verified at <site>" - across three type sizes, a tinted pill and a
   * border, and spelled the brand twice over. Set as one line it keeps the
   * owner's reading order and leaves the footer two things to read: the
   * claim, and the fine print.
   */
  if (includesImportedTotals) {
    // The coverage note is a sentence, not a prefix, so it keeps its own line.
    text(trustLabel, 19, trustY - 36, OG.mutedData, 500);
    text(url, 28, trustY, OG.text, 600, "center", 540, 920);
  } else {
    const measure = (value: string, size: number) => {
      x!.font = fontFor(size, 600, "ui");
      const measured = x!.measureText?.(value)?.width;
      return typeof measured === "number" && Number.isFinite(measured)
        ? measured
        : value.length * size * 0.5;
    };
    /**
     * The claim and the site read as one line, so it is their combined width
     * that has to fit, not either half alone. Step the pair down together;
     * handing canvas a maxWidth would condense one half against the other.
     */
    const gap = 11;
    const tickFor = (size: number) =>
      s.independentlyVerified ? Math.round(size * 0.86) + gap : 0;
    let size = 28;
    let labelWidth = measure(trustLabel, size);
    let urlWidth = measure(url, size);
    while (size > 15 && tickFor(size) + labelWidth + gap + urlWidth > 940) {
      size -= 1;
      labelWidth = measure(trustLabel, size);
      urlWidth = measure(url, size);
    }
    const tickWidth = tickFor(size);
    let cursor = 540 - (tickWidth + labelWidth + gap + urlWidth) / 2;
    if (s.independentlyVerified) {
      /**
       * A drawn check, so the mark never depends on a font's glyph
       * coverage. The label beside it is drawn with `textBaseline =
       * "middle"`, so `trustY` is the middle of the line, not its foot;
       * the tick was authored against a foot baseline and so floated half
       * its own height above the words. Its box spans -17k..-4k, centred
       * on -10.5k, so it comes down by that much.
       */
      const k = size / 22;
      const tickMid = 10.5 * k;
      x.shadowBlur = 0;
      x.shadowOffsetY = 0;
      x.beginPath();
      x.moveTo(cursor + k, trustY - 9 * k + tickMid);
      x.lineTo(cursor + 6 * k, trustY - 4 * k + tickMid);
      x.lineTo(cursor + 17 * k, trustY - 17 * k + tickMid);
      x.lineWidth = 2.6 * k;
      x.lineCap = "round";
      x.lineJoin = "round";
      x.strokeStyle = OG.win;
      x.stroke();
      cursor += tickWidth;
    }
    text(
      trustLabel,
      size,
      trustY,
      s.independentlyVerified ? OG.win : OG.mutedData,
      600,
      "left",
      cursor,
      labelWidth + 4,
    );
    text(
      url,
      size,
      trustY,
      OG.text,
      600,
      "left",
      cursor + labelWidth + gap,
      urlWidth + 4,
    );
  }
  text(
    "Historical SCL-tracked results. Past performance does not guarantee future results.",
    17,
    trustY + 34,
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
