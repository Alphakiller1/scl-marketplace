/**
 * Canvas renderer for the three site-admin recaps.
 *
 * Shares the capper renderer's faces, palette and plate shape through the
 * helpers `recap-graphic.ts` exports, so an admin graphic and a capper
 * graphic are visibly the same product. What differs is the subject: these
 * draw a board of cappers rather than one capper's own results.
 *
 * Owner rules carried over unchanged (`docs/CAPPER_RECAPS.md`):
 * - the period and the as-of date are compulsory and cannot be toggled off;
 * - the watermark is ONE line reading SPORTS CAPPERS LEADERBOARD;
 * - the footer states independent verification and the historical-results
 *   disclaimer, replacing the capper graphic's "Follow the leaderboard".
 */

import { SCL_PUBLIC_DOMAIN } from "@/lib/brand";
import { formatRecord, formatRoi, formatUnits } from "@/lib/format";
import { OG } from "@/lib/og/tokens";
import {
  ADMIN_RECAP_DISCLAIMER,
  adminRecapHeadline,
  adminRecapRangeLabel,
  LEADERBOARD_RECAP_ROWS,
  PODIUM_RECAP_ROWS,
  type AdminRecapData,
  type AdminRecapOptions,
  type AdminRecapRow,
} from "@/lib/admin-recaps";
import {
  asOfLabel,
  avatarHue,
  avatarInitials,
  drawNeonTrophy,
  drawPanel,
  loadRecapFonts,
  oklch,
  RECAP_DIMENSIONS,
  RECAP_FONTS,
  snapWeight,
  type Face,
  type RecapFonts,
} from "@/lib/recap-graphic";

export type AdminRecapRenderInput = {
  data: AdminRecapData;
  options: AdminRecapOptions;
  sportLabel: string;
  /** Which podium card to draw: 0 is first place. Podium recaps only. */
  podiumIndex?: number;
  fonts?: RecapFonts;
};

/**
 * Distance from the canvas bottom to the brand line, and the floor every
 * block of content must respect.
 *
 * These were three separate numbers, and the content floor sat *below* the
 * line: the top-ten board drew its tenth row straight through
 * "SPORTS CAPPERS LEADERBOARD". One constant, one derived floor.
 */
const BRAND_LINE_OFFSET = 262;
const CONTENT_BOTTOM_OFFSET = BRAND_LINE_OFFSET + 36;

/**
 * The crown-and-cup sign the capper calendar draws, set behind a block of
 * content as a watermark. The owners asked for it behind the capper table
 * and behind the podium cards; it is the same path, so the two graphics
 * cannot drift apart.
 *
 * The path is authored in a 120x120 box, so the region is squared off and
 * centred rather than stretched to whatever shape the block happens to be.
 */
function drawTrophyWatermark(
  x: CanvasRenderingContext2D,
  left: number,
  top: number,
  regionWidth: number,
  regionHeight: number,
  strength: number,
  /** Share of the region's width the sign may take. */
  spread = 0.78,
) {
  const size = Math.min(regionWidth * spread, regionHeight * 0.96);
  if (size <= 0) return;
  drawNeonTrophy(
    x,
    left + (regionWidth - size) / 2,
    top + (regionHeight - size) / 2,
    size,
    size,
    strength,
  );
}

const MEDAL_LABELS = ["1ST", "2ND", "3RD"] as const;
/** Gold, silver, bronze are the medal's own colours, not SCL palette. */
const MEDAL_COLORS = ["#F4C24A", "#C9D2DE", "#CE8B52"] as const;
/**
 * Each place as struck metal: a catch-light, the body colour, the shadowed
 * metal of the rim, and the ink the numeral is stamped in. A flat disc with
 * one gradient read as a sticker; the owners asked for something closer to
 * the medals on their own graphics.
 */
const MEDAL_METAL = [
  { light: "#FFF3CE", base: "#F4C24A", dark: "#8A6212", ink: "#3A2706" },
  { light: "#FFFFFF", base: "#C9D2DE", dark: "#67727F", ink: "#2A313B" },
  { light: "#F9DCBE", base: "#CE8B52", dark: "#7A4A22", ink: "#351C08" },
] as const;

/** A medal roundel: knurled rim, bevel, inset face, catch-light, numeral. */
function drawMedal(
  x: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  index: number,
  fonts: RecapFonts,
) {
  const metal = MEDAL_METAL[index] ?? MEDAL_METAL[2]!;
  x.save();

  // Knurling: short ticks around the rim, so the edge catches the eye as
  // milled rather than cut.
  x.strokeStyle = metal.dark;
  x.lineWidth = Math.max(2, r * 0.05);
  for (let i = 0; i < 36; i += 1) {
    const angle = (i / 36) * Math.PI * 2;
    x.beginPath();
    x.moveTo(cx + Math.cos(angle) * r * 0.9, cy + Math.sin(angle) * r * 0.9);
    x.lineTo(cx + Math.cos(angle) * r * 1.01, cy + Math.sin(angle) * r * 1.01);
    x.stroke();
  }

  // The rim, lit from the upper left.
  const rim = x.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  rim.addColorStop(0, metal.light);
  rim.addColorStop(0.42, metal.base);
  rim.addColorStop(1, metal.dark);
  x.beginPath();
  x.arc(cx, cy, r * 0.93, 0, Math.PI * 2);
  x.fillStyle = rim;
  x.fill();
  x.lineWidth = Math.max(2, r * 0.045);
  x.strokeStyle = "#00000055";
  x.stroke();

  // The face sits below the rim, so the bevel between them reads as depth:
  // its gradient runs the other way, which is what a dished surface does.
  const faceR = r * 0.72;
  const face = x.createLinearGradient(
    cx + faceR,
    cy + faceR,
    cx - faceR,
    cy - faceR,
  );
  face.addColorStop(0, metal.light);
  face.addColorStop(0.5, metal.base);
  face.addColorStop(1, metal.dark);
  x.beginPath();
  x.arc(cx, cy, faceR, 0, Math.PI * 2);
  x.fillStyle = face;
  x.fill();
  x.lineWidth = Math.max(1.5, r * 0.03);
  x.strokeStyle = "#00000044";
  x.stroke();

  // One catch-light across the top left, the cue that says polished metal.
  x.beginPath();
  x.arc(cx, cy, r * 0.84, Math.PI * 0.86, Math.PI * 1.52);
  x.lineWidth = Math.max(2, r * 0.07);
  x.strokeStyle = "#FFFFFFAA";
  x.stroke();

  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillStyle = metal.ink;
  x.font = `${snapWeight("display", 700)} ${Math.round(r * 0.62)}px ${fonts.display}`;
  x.fillText(MEDAL_LABELS[index] ?? `${index + 1}`, cx, cy + r * 0.03);
  x.restore();
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timeout = setTimeout(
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

/** Step the size down until the text fits; never condense glyphs. */
function fitFont(
  x: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  start: number,
  weight: number,
  face: Face,
  fonts: RecapFonts,
  min = 12,
): number {
  let size = start;
  while (size > min) {
    x.font = `${snapWeight(face, weight)} ${size}px ${fonts[face]}`;
    if (x.measureText(text).width <= maxWidth) return size;
    size -= 1;
  }
  x.font = `${snapWeight(face, weight)} ${min}px ${fonts[face]}`;
  return min;
}

/** The pink→blue wordmark ramp, the one gradient the contract allows. */
function brandRamp(
  x: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const ramp = x.createLinearGradient(x0, y0, x1, y1);
  ramp.addColorStop(0, OG.pink);
  ramp.addColorStop(0.5, OG.pink);
  ramp.addColorStop(1, OG.blue);
  return ramp;
}

function drawBackground(
  x: CanvasRenderingContext2D,
  width: number,
  height: number,
) {
  x.fillStyle = OG.bg;
  x.fillRect(0, 0, width, height);
  // A soft brand wash from the top corners, the same ink-with-radial look the
  // marketing hero uses, so the board does not read as a flat black slab.
  const wash = x.createRadialGradient(
    width * 0.5,
    -height * 0.1,
    0,
    width * 0.5,
    height * 0.55,
    height * 0.95,
  );
  wash.addColorStop(0, "#2A0E47");
  wash.addColorStop(0.55, "#120B26");
  wash.addColorStop(1, OG.bg);
  x.fillStyle = wash;
  x.fillRect(0, 0, width, height);
}

/**
 * The brand line: one line, hairline rule each side.
 *
 * The owners rejected a tiled diagonal field of this in PR #775 — none of
 * their reference graphics carries one. It is a single centred line.
 */
function drawBrandLine(
  x: CanvasRenderingContext2D,
  width: number,
  y: number,
  fonts: RecapFonts,
) {
  const label = "SPORTS CAPPERS LEADERBOARD";
  x.textAlign = "center";
  x.textBaseline = "middle";
  const size = fitFont(x, label, width - 240, 26, 700, "ui", fonts, 14);
  x.letterSpacing = "6px";
  x.font = `${snapWeight("ui", 700)} ${size}px ${fonts.ui}`;
  x.fillStyle = OG.mutedData;
  x.fillText(label, width / 2, y);
  const textWidth = x.measureText(label).width;
  x.letterSpacing = "0px";
  x.strokeStyle = OG.line;
  x.lineWidth = 1;
  const gap = textWidth / 2 + 28;
  x.beginPath();
  x.moveTo(72, y);
  x.lineTo(width / 2 - gap, y);
  x.moveTo(width / 2 + gap, y);
  x.lineTo(width - 72, y);
  x.stroke();
}

/**
 * Footer: independent verification, then the fine print.
 *
 * The owners' instruction for the podium cards was explicit — replace
 * "Follow the Leaderboard, Win More Bets" with the verification line and the
 * historical-results disclaimer. Every admin recap carries both, so no
 * graphic leaves the building implying a guarantee.
 */
function drawFooter(
  x: CanvasRenderingContext2D,
  width: number,
  height: number,
  fonts: RecapFonts,
) {
  const baseline = height - 112;
  const scrim = x.createLinearGradient(0, height - 220, 0, height);
  scrim.addColorStop(0, "#02040c00");
  scrim.addColorStop(0.45, "#02040cc9");
  scrim.addColorStop(1, "#02040c");
  x.fillStyle = scrim;
  x.fillRect(0, height - 220, width, 220);

  x.textAlign = "center";
  x.textBaseline = "middle";
  /**
   * The owners asked for the claim in green at the URL's own size, with the
   * site itself left white. Drawn as a check, the claim and the URL rather
   * than one string, so an admin recap's footer reads exactly like the
   * capper recap footer they signed off on.
   */
  const claim = "Independently verified at";
  const url = `www.${SCL_PUBLIC_DOMAIN}`;
  const gap = 13;
  const measure = (value: string, px: number) => {
    x.font = `${snapWeight("ui", 700)} ${px}px ${fonts.ui}`;
    const measured = x.measureText?.(value)?.width;
    return typeof measured === "number" && Number.isFinite(measured)
      ? measured
      : value.length * px * 0.5;
  };
  // The claim, the tick and the URL read as one line, so it is their combined
  // width that has to fit. Step the three down together.
  let size = 34;
  let claimW = measure(claim, size);
  let urlW = measure(url, size);
  const tickFor = (px: number) => Math.round(px * 0.86) + gap;
  while (size > 18 && tickFor(size) + claimW + gap + urlW > width - 120) {
    size -= 1;
    claimW = measure(claim, size);
    urlW = measure(url, size);
  }
  const tickW = tickFor(size);
  let cursor = width / 2 - (tickW + claimW + gap + urlW) / 2;

  /**
   * A drawn check, so the mark never depends on a font's glyph coverage.
   *
   * The text beside it is drawn with `textBaseline = "middle"`, so `baseline`
   * is the middle of the line, not its foot. The tick was authored against a
   * foot baseline and so floated about half its own height above the words.
   * Its box spans -17k..-4k, centred on -10.5k, so it comes down by that much.
   */
  const k = size / 22;
  const tickMid = 10.5 * k;
  x.beginPath();
  x.moveTo(cursor + k, baseline - 9 * k + tickMid);
  x.lineTo(cursor + 6 * k, baseline - 4 * k + tickMid);
  x.lineTo(cursor + 17 * k, baseline - 17 * k + tickMid);
  x.lineWidth = 2.6 * k;
  x.lineCap = "round";
  x.lineJoin = "round";
  x.strokeStyle = OG.win;
  x.stroke();
  cursor += tickW;

  x.textAlign = "left";
  x.font = `${snapWeight("ui", 700)} ${size}px ${fonts.ui}`;
  x.fillStyle = OG.win;
  x.fillText(claim, cursor, baseline);
  x.fillStyle = OG.text;
  x.fillText(url, cursor + claimW + gap, baseline);
  x.textAlign = "center";

  const fineSize = fitFont(
    x,
    ADMIN_RECAP_DISCLAIMER,
    width - 120,
    22,
    500,
    "ui",
    fonts,
    13,
  );
  x.font = `${snapWeight("ui", 500)} ${fineSize}px ${fonts.ui}`;
  x.fillStyle = OG.muted;
  x.fillText(ADMIN_RECAP_DISCLAIMER, width / 2, baseline + fineSize + 22);
}

/** Headline block: wordmark, period pill, and the dates it covers. */
function drawHead(
  x: CanvasRenderingContext2D,
  width: number,
  o: AdminRecapOptions,
  data: AdminRecapData,
  sportLabel: string,
  fonts: RecapFonts,
  compact: boolean,
): number {
  x.textAlign = "center";
  x.textBaseline = "middle";

  const markSize = fitFont(
    x,
    "SPORTS CAPPERS LEADERBOARD",
    width - 110,
    compact ? 58 : 66,
    700,
    "display",
    fonts,
    28,
  );
  x.font = `${snapWeight("display", 700)} ${markSize}px ${fonts.display}`;
  x.fillStyle = brandRamp(x, 80, 0, width - 80, 0);
  const markY = compact ? 86 : 104;
  x.fillText("SPORTS CAPPERS LEADERBOARD", width / 2, markY);

  x.font = `${snapWeight("ui", 600)} ${compact ? 17 : 19}px ${fonts.ui}`;
  x.letterSpacing = "5px";
  x.fillStyle = OG.mutedData;
  x.fillText(
    `WWW.${SCL_PUBLIC_DOMAIN.toUpperCase()}`,
    width / 2,
    markY + markSize * 0.62,
  );
  x.letterSpacing = "0px";

  // Period pill — compulsory, never a toggle.
  const headline = adminRecapHeadline(o, sportLabel);
  const pillY = markY + markSize * 0.62 + (compact ? 58 : 70);
  const pillSize = fitFont(
    x,
    headline,
    width - 300,
    compact ? 46 : 54,
    700,
    "display",
    fonts,
    24,
  );
  x.font = `${snapWeight("display", 700)} ${pillSize}px ${fonts.display}`;
  const pillW = Math.min(width - 150, x.measureText(headline).width + 110);
  const pillH = pillSize + 34;
  drawPanel(
    x,
    (width - pillW) / 2,
    pillY - pillH / 2,
    pillW,
    pillH,
    brandRamp(x, (width - pillW) / 2, 0, (width + pillW) / 2, 0),
  );
  x.fillStyle = OG.text;
  x.fillText(headline, width / 2, pillY);

  // The window's actual dates, then the day the graphic was made. Both are
  // what stop a recap being recycled as current.
  const range =
    o.kind === "honors"
      ? data.honorsPeriodLabel.toUpperCase()
      : adminRecapRangeLabel(o.window);
  let y = pillY + pillH / 2 + (compact ? 26 : 32);
  if (range) {
    x.font = `${snapWeight("ui", 600)} ${compact ? 25 : 29}px ${fonts.ui}`;
    x.fillStyle = OG.pinkText;
    x.fillText(range, width / 2, y);
    y += compact ? 30 : 34;
  }
  const asOf = asOfLabel(data.today);
  if (asOf) {
    x.font = `${snapWeight("ui", 500)} ${compact ? 19 : 22}px ${fonts.ui}`;
    x.letterSpacing = "3px";
    x.fillStyle = OG.muted;
    x.fillText(asOf, width / 2, y);
    x.letterSpacing = "0px";
    y += compact ? 24 : 28;
  }
  return y;
}

/** The capper tile: their logo, or initials on the same hue-seeded square. */
async function drawIdentity(
  x: CanvasRenderingContext2D,
  row: AdminRecapRow,
  left: number,
  top: number,
  size: number,
  fonts: RecapFonts,
) {
  const radius = Math.round(size * 0.26);
  x.save();
  x.beginPath();
  x.roundRect(left, top, size, size, radius);
  x.clip();
  let drawn = false;
  if (row.avatarUrl) {
    try {
      const image = await loadImage(
        `/_next/image?url=${encodeURIComponent(row.avatarUrl)}&w=256&q=75`,
      );
      const scale = Math.max(size / image.width, size / image.height);
      const w = image.width * scale;
      const h = image.height * scale;
      x.drawImage(image, left + (size - w) / 2, top + (size - h) / 2, w, h);
      drawn = true;
    } catch {
      drawn = false;
    }
  }
  if (!drawn) {
    // Seeded on the name, exactly as CapperAvatar does, so the tile is the
    // same colour here as on the capper's profile.
    const hue = avatarHue(row.name);
    x.fillStyle = oklch(0.42, 0.12, hue);
    x.fillRect(left, top, size, size);
    x.fillStyle = oklch(0.96, 0.02, hue);
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.font = `${snapWeight("display", 700)} ${Math.round(size * 0.42)}px ${fonts.display}`;
    x.fillText(avatarInitials(row.name), left + size / 2, top + size / 2 + 2);
  }
  x.restore();
  x.strokeStyle = OG.line;
  x.lineWidth = 2;
  x.beginPath();
  x.roundRect(left + 1, top + 1, size - 2, size - 2, radius);
  x.stroke();
}

/** Site-wide board: rank, capper, record, units — the owners' top ten. */
async function drawLeaderboard(
  x: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: AdminRecapData,
  o: AdminRecapOptions,
  headBottom: number,
  fonts: RecapFonts,
) {
  const left = 64;
  const right = width - 64;
  const top = headBottom + 24;
  const bottom = height - CONTENT_BOTTOM_OFFSET;
  const headerH = 54;
  const room = bottom - top - headerH - 14;
  /**
   * A row below this reads as grey mush at thumbnail size, and the owners
   * asked for larger figures, not smaller. So the floor caps how many rows
   * a canvas may show rather than pushing the extra ones past the content
   * floor: the square used to drive rows nine and ten straight through the
   * watermark and the footer. Portrait and story still hold all ten.
   */
  const MIN_STEP = 52;
  const fits = Math.max(1, Math.floor(room / MIN_STEP));
  const rows = data.rows.slice(0, Math.min(LEADERBOARD_RECAP_ROWS, fits));
  /**
   * Rows fill the room they are given. The cap used to be a flat 96px, which
   * story (1920 tall) hit with 200px to spare — the board bunched into the
   * middle of the canvas with a dead band under it, which is the "scrunched"
   * the owners reported. 132 is loose enough for story to breathe and still
   * stops a three-row board drawing rows the height of a phone.
   */
  const step = Math.min(132, Math.floor(room / (rows.length || 1)));
  /**
   * Type scales with the step but is clamped at both ends: a floor so the
   * portrait board is legible at thumbnail size, which is what the owners
   * asked for, and a ceiling so story does not render a leaderboard in
   * headline type.
   */
  const clamp = (value: number, min: number, max: number) =>
    Math.round(Math.max(min, Math.min(max, value)));
  const rankSize = clamp(step * 0.58, 30, 58);
  const handleMax = clamp(step * 0.52, 24, 46);
  const recordSize = clamp(step * 0.44, 22, 36);
  const figureSize = clamp(step * 0.52, 24, 44);

  /**
   * When the cap binds, the leftover room is split above and below rather
   * than all of it piling up under the last row.
   */
  const slack = Math.max(0, room - step * rows.length);
  const tableTop = top + Math.floor(slack / 2);

  /**
   * Rank, logo and handle are laid out left to right off the widest rank at
   * its real size. At a fixed 44px centre a two-digit 10 ran into the logo
   * once the type grew.
   */
  const tile = Math.round(step * 0.62);
  x.font = `${snapWeight("display", 700)} ${rankSize}px ${fonts.display}`;
  const rankW = Math.max(
    0,
    ...rows.map((row) => x.measureText(String(row.rank)).width),
  );
  const colRank = Math.round(left + 20 + rankW / 2);
  const tileX = Math.round(left + 20 + rankW + 18);
  const colUnits = right - 26;
  const colCapper = tileX + tile + 18;
  /**
   * The record used to sit at a fixed `right - 250`. With the type now
   * scaling, a long record on a story canvas ran into the units beside it,
   * so both figure columns are laid out from the right edge off their own
   * measured widths and keep a 44px gutter whatever size they render at.
   */
  const figures = rows.map((row) =>
    o.metric === "roi" ? formatRoi(row.roi) : formatUnits(row.units),
  );
  const records = rows.map((row) =>
    formatRecord(row.record.w, row.record.l, row.record.p),
  );
  x.font = `${snapWeight("data", 700)} ${figureSize}px ${fonts.data}`;
  const figureW = Math.max(0, ...figures.map((v) => x.measureText(v).width));
  x.font = `${snapWeight("data", 600)} ${recordSize}px ${fonts.data}`;
  const recordW = Math.max(0, ...records.map((v) => x.measureText(v).width));
  const colRecord = Math.round(colUnits - figureW - 44 - recordW / 2);

  // Behind the rows, not over them: the rows paint their own bands on top.
  drawTrophyWatermark(
    x,
    left,
    tableTop + headerH,
    right - left,
    bottom - tableTop - headerH,
    0.26,
  );

  x.textBaseline = "middle";
  x.font = `${snapWeight("ui", 700)} 25px ${fonts.ui}`;
  x.letterSpacing = "3px";
  x.fillStyle = OG.mutedData;
  x.textAlign = "center";
  x.fillText("#", colRank, tableTop + headerH / 2);
  x.textAlign = "left";
  x.fillText("CAPPER", colCapper, tableTop + headerH / 2);
  x.textAlign = "center";
  x.fillText("RECORD", colRecord, tableTop + headerH / 2);
  x.textAlign = "right";
  x.fillText(
    o.metric === "roi" ? "ROI%" : "UNITS",
    colUnits,
    tableTop + headerH / 2,
  );
  x.letterSpacing = "0px";

  x.strokeStyle = OG.line;
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(left, tableTop + headerH);
  x.lineTo(right, tableTop + headerH);
  x.stroke();

  for (const [index, row] of rows.entries()) {
    const y = tableTop + headerH + 14 + index * step + step / 2;
    if (index % 2 === 0) {
      x.fillStyle = OG.card + "99";
      x.beginPath();
      x.roundRect(left, y - step / 2 + 3, right - left, step - 6, 14);
      x.fill();
    }

    x.textAlign = "center";
    x.fillStyle = index < 3 ? MEDAL_COLORS[index]! : OG.mutedData;
    x.font = `${snapWeight("display", 700)} ${rankSize}px ${fonts.display}`;
    x.fillText(String(row.rank), colRank, y);

    await drawIdentity(x, row, tileX, y - tile / 2, tile, fonts);

    x.textAlign = "left";
    x.fillStyle = OG.text;
    const handleSize = fitFont(
      x,
      row.handle,
      colRecord - recordW / 2 - colCapper - 28,
      handleMax,
      600,
      "ui",
      fonts,
      16,
    );
    x.font = `${snapWeight("ui", 600)} ${handleSize}px ${fonts.ui}`;
    x.fillText(row.handle, colCapper, y);

    x.textAlign = "center";
    x.fillStyle = OG.mutedData;
    x.font = `${snapWeight("data", 600)} ${recordSize}px ${fonts.data}`;
    x.fillText(records[index]!, colRecord, y);

    const positive = (o.metric === "roi" ? row.roi : row.units) >= 0;
    x.textAlign = "right";
    x.fillStyle = positive ? OG.win : OG.loss;
    x.font = `${snapWeight("data", 700)} ${figureSize}px ${fonts.data}`;
    x.fillText(figures[index]!, colUnits, y);
  }

  drawBrandLine(x, width, height - BRAND_LINE_OFFSET, fonts);
  return rows.length;
}

/** One podium card — the owners' per-capper graphic with a medal. */
async function drawPodium(
  x: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: AdminRecapData,
  o: AdminRecapOptions,
  headBottom: number,
  index: number,
  sportLabel: string,
  fonts: RecapFonts,
) {
  const row = data.rows[index];
  if (!row) return;

  // Medal roundel, top left, outside the centred head block.
  drawMedal(x, 104, 168, 62, index, fonts);

  /**
   * The tile used to be a fixed 230px, which on the square canvas pushed the
   * bottom two plates through the watermark. It now takes a share of what
   * the head and the footer leave, so portrait and story are unchanged and
   * the square shrinks the logo instead of overflowing.
   */
  /**
   * Logo, handle and the four plates are sized against the room the head
   * and footer leave, then the block is centred in it. The caps used to be
   * flat (230 logo, 126 plate), which story cleared with 600px to spare:
   * the card read as bunched under the header with a dead half beneath.
   */
  const contentTop = headBottom + 22;
  const contentBottom = height - CONTENT_BOTTOM_OFFSET;
  // 24px stays unspent so the lower plates never crowd the brand line.
  const avail = Math.max(0, contentBottom - contentTop - 24);
  const gap = 22;
  const cellW = (width - 128 - gap) / 2;
  const handleGap = 54;
  const tile = Math.max(120, Math.min(340, Math.round(avail * 0.36)));
  // No floor on the plate: a floor here is what put it over the brand line.
  const cellH = Math.min(
    190,
    Math.floor((avail - tile - handleGap * 2 - gap) / 2),
  );
  const blockH = tile + handleGap * 2 + cellH * 2 + gap;
  const tileTop = contentTop + Math.max(0, Math.floor((avail - blockH) / 2));

  // Behind the logo and the four plates, as the owners asked.
  drawTrophyWatermark(x, 64, contentTop, width - 128, avail, 0.34, 1);
  await drawIdentity(x, row, (width - tile) / 2, tileTop, tile, fonts);

  x.textAlign = "center";
  x.textBaseline = "middle";
  const handleY = tileTop + tile + handleGap;
  const handleSize = fitFont(
    x,
    row.handle.toUpperCase(),
    width - 150,
    56,
    700,
    "display",
    fonts,
    26,
  );
  x.letterSpacing = "4px";
  x.font = `${snapWeight("display", 700)} ${handleSize}px ${fonts.display}`;
  x.fillStyle = OG.text;
  x.fillText(row.handle.toUpperCase(), width / 2, handleY);
  x.letterSpacing = "0px";

  // Record / Units / Sports / ROI, the four plates on the owners' reference.
  const cells: [string, string, string][] = [
    ["RECORD", formatRecord(row.record.w, row.record.l, row.record.p), OG.text],
    ["UNITS", formatUnits(row.units), row.units >= 0 ? OG.win : OG.loss],
    ["SPORTS", (o.sport === "ALL" ? "ALL" : sportLabel).toUpperCase(), OG.text],
    ["ROI%", formatRoi(row.roi), row.roi >= 0 ? OG.win : OG.loss],
  ];
  const gridTop = handleY + handleGap;

  // One fitted size shared by every value, sized by the longest, so a long
  // record does not render smaller than the ROI beside it. The ceiling
  // keeps a tall story plate from dwarfing its own label.
  let valueSize = Math.min(76, Math.round(cellH * 0.46));
  for (const [, value] of cells) {
    valueSize = Math.min(
      valueSize,
      fitFont(x, value, cellW - 44, valueSize, 700, "data", fonts, 18),
    );
  }

  for (const [i, [label, value, tone]] of cells.entries()) {
    const cx = 64 + (i % 2) * (cellW + gap);
    const cy = gridTop + Math.floor(i / 2) * (cellH + gap);
    drawPanel(
      x,
      cx,
      cy,
      cellW,
      cellH,
      brandRamp(x, cx, cy, cx + cellW, cy + cellH),
    );
    x.textAlign = "center";
    x.fillStyle = OG.mutedData;
    x.letterSpacing = "3px";
    x.font = `${snapWeight("ui", 700)} ${Math.round(cellH * 0.19)}px ${fonts.ui}`;
    x.fillText(label, cx + cellW / 2, cy + cellH * 0.28);
    x.letterSpacing = "0px";
    x.fillStyle = tone;
    x.font = `${snapWeight("data", 700)} ${valueSize}px ${fonts.data}`;
    x.fillText(value, cx + cellW / 2, cy + cellH * 0.68);
  }

  drawBrandLine(x, width, height - BRAND_LINE_OFFSET, fonts);
}

/** Monthly honors: category, capper, and the chosen column, descending. */
function drawHonors(
  x: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: AdminRecapData,
  o: AdminRecapOptions,
  headBottom: number,
  fonts: RecapFonts,
) {
  const rows = data.honors;
  const left = 64;
  const right = width - 64;
  const top = headBottom + 26;
  const bottom = height - CONTENT_BOTTOM_OFFSET;
  const headerH = 56;
  /**
   * Six categories fit every size today; computed rather than floored so a
   * seventh could never run through the brand line. The 92px cap story used
   * to hit left 600px of dead canvas under the last plate, the same
   * bunching the owners reported on the board.
   */
  const step = Math.min(
    186,
    Math.floor((bottom - top - headerH - 14) / (rows.length || 1)),
  );
  /**
   * The plate itself stops growing before the step does: on story the six
   * categories then sit at a readable height with air between them, rather
   * than as six tall empty slabs or as a bunched block with a dead band
   * beneath it.
   */
  const panelH = Math.min(step - 8, 132);
  const clamp = (value: number, min: number, max: number) =>
    Math.round(Math.max(min, Math.min(max, value)));
  const categoryMax = clamp(step * 0.44, 24, 48);
  const handleMax = clamp(step * 0.38, 21, 42);
  const valueSize = clamp(step * 0.42, 23, 44);

  const slack = Math.max(0, bottom - top - headerH - 14 - step * rows.length);
  const tableTop = top + Math.floor(slack / 2);

  const colCategory = left + 18;
  const colCapper = left + 300;
  const colValue = right - 24;
  // The value column reserves its own measured width, so a bigger figure
  // cannot push into the handle beside it.
  const values = rows.map((honor) =>
    o.metric === "roi" ? formatRoi(honor.roi) : formatUnits(honor.units),
  );
  x.font = `${snapWeight("data", 700)} ${valueSize}px ${fonts.data}`;
  const valueW = Math.max(0, ...values.map((v) => x.measureText(v).width));

  x.textBaseline = "middle";
  x.font = `${snapWeight("ui", 700)} 25px ${fonts.ui}`;
  x.letterSpacing = "3px";
  x.fillStyle = OG.mutedData;
  x.textAlign = "left";
  x.fillText("CATEGORY", colCategory, tableTop + headerH / 2);
  x.fillText("CAPPER", colCapper, tableTop + headerH / 2);
  x.textAlign = "right";
  x.fillText(
    o.metric === "roi" ? "ROI%" : "UNITS",
    colValue,
    tableTop + headerH / 2,
  );
  x.letterSpacing = "0px";

  x.strokeStyle = OG.line;
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(left, tableTop + headerH);
  x.lineTo(right, tableTop + headerH);
  x.stroke();

  for (const [index, honor] of rows.entries()) {
    const y = tableTop + headerH + 14 + index * step + step / 2;
    drawPanel(
      x,
      left,
      y - panelH / 2,
      right - left,
      panelH,
      brandRamp(x, left, y, right, y),
    );

    x.textAlign = "left";
    x.fillStyle = OG.text;
    const categorySize = fitFont(
      x,
      honor.categoryLabel.toUpperCase(),
      colCapper - colCategory - 40,
      categoryMax,
      700,
      "display",
      fonts,
      15,
    );
    x.font = `${snapWeight("display", 700)} ${categorySize}px ${fonts.display}`;
    x.fillText(honor.categoryLabel.toUpperCase(), colCategory + 10, y);

    x.strokeStyle = OG.line;
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(colCapper - 22, y - panelH * 0.28);
    x.lineTo(colCapper - 22, y + panelH * 0.28);
    x.stroke();

    x.fillStyle = OG.text;
    const handleSize = fitFont(
      x,
      honor.handle,
      colValue - 14 - valueW - 36 - colCapper,
      handleMax,
      600,
      "ui",
      fonts,
      15,
    );
    x.font = `${snapWeight("ui", 600)} ${handleSize}px ${fonts.ui}`;
    x.fillText(honor.handle, colCapper, y);

    const positive = (o.metric === "roi" ? honor.roi : honor.units) >= 0;
    x.textAlign = "right";
    x.fillStyle = positive ? OG.win : OG.loss;
    x.font = `${snapWeight("data", 700)} ${valueSize}px ${fonts.data}`;
    x.fillText(values[index]!, colValue - 14, y);
  }

  drawBrandLine(x, width, height - BRAND_LINE_OFFSET, fonts);
}

/**
 * One renderer drives preview, PNG download and the share dialog, so what an
 * admin approves on screen is exactly what posts.
 */
export async function renderAdminRecap(
  canvas: HTMLCanvasElement,
  input: AdminRecapRenderInput,
) {
  const { data, options: o, sportLabel } = input;
  const fonts = input.fonts ?? RECAP_FONTS;
  await loadRecapFonts(fonts);

  const [width, height] = RECAP_DIMENSIONS[o.format];
  canvas.width = width;
  canvas.height = height;
  const x = canvas.getContext("2d");
  if (!x) throw Error("Your browser cannot render this graphic.");
  const compact = height === 1080;

  drawBackground(x, width, height);
  const headBottom = drawHead(x, width, o, data, sportLabel, fonts, compact);

  let rowsDrawn = 0;
  if (o.kind === "leaderboard") {
    rowsDrawn = await drawLeaderboard(
      x,
      width,
      height,
      data,
      o,
      headBottom,
      fonts,
    );
  } else if (o.kind === "podium") {
    await drawPodium(
      x,
      width,
      height,
      data,
      o,
      headBottom,
      Math.min(Math.max(input.podiumIndex ?? 0, 0), PODIUM_RECAP_ROWS - 1),
      sportLabel,
      fonts,
    );
  } else {
    drawHonors(x, width, height, data, o, headBottom, fonts);
  }

  drawFooter(x, width, height, fonts);
  // How many board rows actually reached the graphic, so the studio can say
  // when a format holds fewer cappers than the board has.
  return { rowsDrawn };
}

/** File name for a downloaded admin recap. */
export function adminRecapFileName(
  o: AdminRecapOptions,
  data: AdminRecapData,
  podiumIndex?: number,
): string {
  const parts = [
    "scl",
    o.kind,
    o.kind === "podium" ? `${(podiumIndex ?? 0) + 1}` : "",
    o.kind === "honors"
      ? data.honorsPeriodLabel.replace(/\s+/g, "-")
      : o.window,
    o.sport !== "ALL" ? o.sport : "",
    data.today,
  ].filter(Boolean);
  return `${parts.join("-").toLowerCase()}.png`;
}
