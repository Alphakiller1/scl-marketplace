import { SCL_LOGO_PATHS } from "@/lib/scl-logo-paths";
import {
  SCL_BRAND_NAME,
  SCL_PUBLIC_DOMAIN,
  RECAP_DISCLAIMER,
} from "@/lib/brand";
import { bareHandle, formatHandle } from "@/lib/identity";
import { OG } from "@/lib/og/tokens";
import { drawRecapPhoto } from "@/lib/recap-artwork";
import type { RecapOptions } from "@/lib/recaps";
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
export function resolveRecapFonts() {
  // next/font hashes each family name, so resolve the real stacks from the
  // design tokens and let the graphic draw in the product's own faces.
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

export type RecapImageLoader = (source: string) => Promise<RecapImage>;
export function loadRecapImage(source: string): Promise<RecapImage> {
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
export function displayValue(value: number, digits: number) {
  return Number(value.toFixed(digits)) || 0;
}

type Paint = string | CanvasGradient;
type Identity = { name: string; handle: string; avatarUrl?: string | null };

// Live leaderboard rows use the username for both fields.
export function recapIdentity(row: Identity) {
  const handle = formatHandle(row.handle) ?? "";
  const repeated =
    handle &&
    bareHandle(row.name)?.toLowerCase() === handle.slice(1).toLowerCase();
  return repeated || !row.name.trim()
    ? { name: handle, handle: "" }
    : { name: row.name, handle };
}
export type Metric = {
  label: string;
  value: string;
  numeric?: number;
  face?: Face;
};
export const tone = (n: number) =>
  n > 0 ? OG.win : n < 0 ? OG.lossOnTint : OG.text;
const { text: white, mutedData: mist, ink900: ink, bg, line, win } = OG;
const brand = SCL_BRAND_NAME.toUpperCase();
export async function recapLogo(row: Identity, load: RecapImageLoader) {
  if (!row.avatarUrl) return null;
  try {
    const image = await load(
      "/_next/image?url=" + encodeURIComponent(row.avatarUrl) + "&w=256&q=75",
    );
    return image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null;
  } catch {
    return null;
  }
}
function logoBox(side: number, logo: RecapImage | null) {
  const ratio = logo
    ? Math.min(2.4, Math.max(1, logo.naturalWidth / logo.naturalHeight))
    : 1;
  return { width: side * Math.sqrt(ratio), height: side / Math.sqrt(ratio) };
}

/** Shared 1080px grid for both studios. Each render owns its fonts, canvas and image source. */
export async function createRecapDesign(
  canvas: RecapCanvas,
  format: RecapOptions["format"],
  fonts: RecapFonts,
  createPath: (svg: string) => Path2D,
) {
  await loadRecapFonts(fonts);
  const [width, height] = RECAP_DIMENSIONS[format];
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw Error("Your browser cannot render this graphic.");
  const x = context;
  const size = (square: number, portrait: number, story: number) =>
    format === "story" ? story : format === "square" ? square : portrait;
  const top = size(60, 73, 139),
    /*
     * A story reserves its bottom ~250px for Instagram's reply bar. The
     * footer used to end 108px from the frame, which put the disclaimer -
     * the one line that declares the card a past-performance claim - under
     * that chrome. Portrait and square carry no such overlay.
     */
    foot = height - size(144, 159, 390),
    begin = top + size(42, 53, 67);
  function rect(
    left: number,
    y: number,
    w: number,
    h: number,
    fill: Paint,
    radius = 0,
    edge?: string,
  ) {
    x.fillStyle = fill;
    if (!radius) {
      x.fillRect(left, y, w, h);
      return;
    }
    x.beginPath();
    x.roundRect(left, y, w, h, radius);
    x.fill();
    if (edge) {
      x.strokeStyle = edge;
      x.lineWidth = 1.5;
      x.stroke();
    }
  }
  function rule(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string = line,
    weight = 2,
  ) {
    x.beginPath();
    x.moveTo(x1, y1);
    x.lineTo(x2, y2);
    x.lineWidth = weight;
    x.strokeStyle = color;
    x.stroke();
  }
  function ramp(left: number, right: number) {
    const a = x.createLinearGradient(left, 0, right, 0);
    a.addColorStop(0, OG.pink);
    a.addColorStop(1, OG.blue);
    return a;
  }
  function font(px: number, face: Face, weight: number) {
    x.font = snapWeight(face, weight) + " " + px + "px " + fonts[face];
  }
  function measure(value: string, px: number, face: Face, weight: number) {
    font(px, face, weight);
    const measured = x.measureText(value)?.width;
    return Number.isFinite(measured) ? measured : value.length * px * 0.58;
  }
  function fitFont(
    value: string,
    px: number,
    face: Face,
    weight: number,
    max: number,
  ) {
    let at = Math.floor(px);
    while (at > 1 && measure(value, at, face, weight) > max) at--;
    return at;
  }
  function txt(
    value: string | number,
    left: number,
    y: number,
    px: number,
    color: string = white,
    face: Face = "ui",
    weight = 700,
    align: CanvasTextAlign = "left",
    max = 980,
    tracking = 0,
  ) {
    x.save();
    const text = String(value);
    x.letterSpacing = tracking + "px";
    const at = fitFont(text, px, face, weight, max);
    font(at, face, weight);
    x.fillStyle = color;
    x.textAlign = align;
    x.textBaseline = "alphabetic";
    const m = x.measureText(face === "data" ? "08" : "HH");
    const mid = Number.isFinite(m?.actualBoundingBoxAscent)
      ? (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2
      : at * 0.35;
    x.fillText(text, left, Math.round(y + mid));
    x.restore();
    // Also reset for canvas implementations that do not stack tracking.
    x.letterSpacing = "0px";
  }
  function header(today: string, artwork?: RecapImage | null) {
    const performance = artwork !== undefined;
    if (performance) {
      drawRecapPhoto(x, artwork, width, height);
      rect(0, 0, width, height, bg + "55");
      // Keep names readable even on light stadium backgrounds.
      rect(0, begin, width, height * 0.42 - begin, bg + "77");
    } else rect(0, 0, width, height, bg);
    x.save();
    x.translate(width / 2, height / 2);
    x.rotate(-Math.PI / 7);
    x.globalAlpha = performance ? 0.055 : 0.032;
    font(36, "ui", 700);
    x.letterSpacing = "3px";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillStyle = white;
    const reach = Math.hypot(width, height) / 2;
    for (let j = -Math.ceil(reach / 164); j <= Math.ceil(reach / 164); j++)
      for (let i = -2; i <= 2; i++)
        x.fillText(brand, i * 740 + (j % 2) * 370, j * 164);
    x.restore();
    x.globalAlpha = 1;
    x.letterSpacing = "0px";
    if (performance) rect(0, 0, width, begin, bg + "f5");
    x.save();
    // Draw the same 32-unit trophy as SclLogo at native export resolution.
    x.translate(45, top - 36);
    x.scale(2.35, 2.35);
    const gradient = x.createLinearGradient(6, 4, 26, 28);
    gradient.addColorStop(0, OG.pink);
    gradient.addColorStop(0.5, OG.pink);
    gradient.addColorStop(1, OG.blue);
    x.fillStyle = OG.pink;
    x.fill(createPath(SCL_LOGO_PATHS.crown));
    x.fillStyle = gradient;
    x.fill(createPath(SCL_LOGO_PATHS.bowl));
    x.lineWidth = 1.7;
    x.lineCap = "round";
    x.strokeStyle = gradient;
    x.stroke(createPath(SCL_LOGO_PATHS.handles));
    x.fillStyle = OG.blue;
    x.fill(createPath(SCL_LOGO_PATHS.stem));
    x.fill(createPath(SCL_LOGO_PATHS.base));
    x.restore();
    txt(brand, 130, top, 32, white, "display", 700, "left", 599, 1.7);
    txt(asOfLabel(today), 1024, top, 23, white, "ui", 600, "right", 335, 1.4);
    rect(0, begin, width, 4, ramp(0, width));
  }
  function avatar(
    row: Identity,
    logo: RecapImage | null,
    left: number,
    y: number,
    side: number,
  ) {
    const box = logoBox(side, logo);
    const top = y + side / 2 - box.height;
    const radius = box.height * 0.22;
    if (logo) {
      const scale = Math.max(
        box.width / logo.naturalWidth,
        box.height / logo.naturalHeight,
      );
      const w = logo.naturalWidth * scale,
        h = logo.naturalHeight * scale;
      x.save();
      x.beginPath();
      x.roundRect(left, top, box.width, box.height, radius);
      x.clip();
      x.drawImage(
        logo,
        left + (box.width - w) / 2,
        top + (box.height - h) / 2,
        w,
        h,
      );
      x.restore();
    } else {
      const hue = avatarHue(row.name);
      rect(
        left,
        top,
        side,
        side,
        oklch(0.38, 0.06, hue),
        radius,
        oklch(0.5, 0.11, hue),
      );
      txt(
        avatarInitials(row.name),
        left + side / 2,
        y,
        Math.round(side * 0.56),
        white,
        "display",
        700,
        "center",
        side * 0.86,
      );
    }
    return box.width;
  }
  // Move the identity below the month before a wide logo squeezes
  // either the display name or the handle into unreadably small type.
  function needsIdentityRow(
    row: Identity,
    logo: RecapImage | null,
    side: number,
  ) {
    const room = 1024 - logoBox(side, logo).width - 24 - 676;
    const { name, handle } = recapIdentity(row);
    return (
      measure(
        name.startsWith("@") ? name : name.toUpperCase(),
        22,
        "display",
        700,
      ) > room || measure(handle, 18, "ui", 600) > room
    );
  }
  function identity(
    row: Identity,
    logo: RecapImage | null,
    y: number,
    side: number,
    nameSize: number,
    handleSize: number,
    right = false,
  ) {
    const box = logoBox(side, logo),
      gap = 24;
    const { name: primary, handle } = recapIdentity(row);
    const name = primary.startsWith("@") ? primary : primary.toUpperCase();
    const max = right ? 1024 - box.width - gap - 676 : 932 - box.width - gap;
    const nameWidth = measure(name, nameSize, "display", 700);
    const handleWidth = measure(handle, handleSize, "ui", 600);
    const block =
      box.width + gap + Math.min(max, Math.max(nameWidth, handleWidth));
    const left = right ? 1024 - box.width : (width - block) / 2;
    avatar(row, logo, left, y, side);
    const anchor = right ? left - gap : left + box.width + gap,
      align = right ? "right" : "left";
    txt(
      name,
      anchor,
      y - (handle ? side * 0.17 : 0),
      nameSize,
      white,
      "display",
      700,
      align,
      max,
    );
    if (handle)
      txt(
        handle,
        anchor,
        y + side * 0.25,
        handleSize,
        right ? mist : white,
        "ui",
        600,
        align,
        max,
      );
  }
  /** Keep the four-value grid in reading order. A lone last metric spans the full row. */
  function metrics(
    entries: Metric[],
    y: number,
    h: number,
    cols: number,
    px: number,
  ) {
    if (!entries.length) return;
    const count = Math.min(entries.length, cols),
      cells = Math.ceil(entries.length / count);
    const ww = 968 / count,
      hh = h / cells;
    rect(56, y, 968, h, ink + "fa", 18, line);
    rect(76, y, 928, 4, ramp(76, 1004));
    const shared = entries.reduce(
      (limit, item) =>
        Math.min(
          limit,
          fitFont(
            item.value,
            px,
            item.face ?? "data",
            600,
            Math.min(440, ww - 36),
          ),
        ),
      px,
    );
    for (const [i, item] of entries.entries()) {
      const row = Math.floor(i / count),
        col = i % count;
      const rowWidth = 968 / Math.min(count, entries.length - row * count);
      const left = 56 + rowWidth * col,
        center = left + rowWidth / 2,
        cy = y + row * hh;
      if (col) rule(left, cy + 18, left, cy + hh - 18);
      if (row && !col) rule(76, cy, 1004, cy);
      txt(
        item.label,
        center,
        cy + hh * 0.295,
        cols === 2 ? size(23, 26, 29) : size(18, 22, 25),
        mist,
        "ui",
        700,
        "center",
        rowWidth - 22,
        2.5,
      );
      txt(
        item.value,
        center,
        cy + hh * 0.655,
        shared,
        tone(item.numeric ?? 0),
        item.face ?? "data",
        600,
        "center",
        rowWidth - 36,
      );
    }
  }
  function footer(verified: boolean, coverage = "") {
    rect(0, foot, width, height - foot, bg + "f5");
    rule(56, foot, 1024, foot);
    // A story's footer band is far taller than its contents, because the
    // frame below is Instagram's. Anchor the block just under the rule
    // rather than centring it in that band, which would push the
    // disclaimer back down into the chrome.
    const center = foot + size(53, 60, 56);
    const url = "www." + SCL_PUBLIC_DOMAIN;
    if (coverage) {
      txt(coverage, 540, center - 27, 22, mist, "ui", 500, "center", 940);
      txt(url, 540, center + 7, 28, white, "ui", 600, "center", 940);
    } else {
      const trust = verified
        ? "Independently verified at"
        : "Results tracked at";
      const tick = verified ? 37 : 0;
      let px = size(29, 31, 32);
      const span = () =>
        measure(trust, px, "ui", 600) + measure(url, px, "ui", 600) + tick + 13;
      while (px > 16 && span() > 960) px--;
      const left = (width - span()) / 2;
      if (verified) {
        x.save();
        x.lineCap = "round";
        x.lineJoin = "round";
        x.beginPath();
        x.moveTo(left, center);
        x.lineTo(left + 8, center + 8);
        x.lineTo(left + 25, center - 11);
        x.strokeStyle = win;
        x.lineWidth = 4;
        x.stroke();
        x.restore();
      }
      txt(trust, left + tick, center, px, verified ? win : mist, "ui", 600);
      txt(
        url,
        left + tick + 13 + measure(trust, px, "ui", 600),
        center,
        px,
        white,
        "ui",
        600,
      );
    }
    txt(
      RECAP_DISCLAIMER,
      540,
      center + size(43, 46, 47),
      23,
      mist,
      "ui",
      500,
      "center",
      968,
    );
  }
  return {
    x,
    size,
    begin,
    foot,
    header,
    footer,
    rect,
    rule,
    ramp,
    txt,
    measure,
    fitFont,
    avatar,
    needsIdentityRow,
    identity,
    metrics,
  };
}
export type RecapDesign = Awaited<ReturnType<typeof createRecapDesign>>;
