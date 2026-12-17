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

const MEDAL_LABELS = ["1ST", "2ND", "3RD"] as const;
/** Gold, silver, bronze are the medal's own colours, not SCL palette. */
const MEDAL_COLORS = ["#F4C24A", "#C9D2DE", "#CE8B52"] as const;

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

  // A drawn check, so the mark never depends on a font's glyph coverage.
  const k = size / 22;
  x.beginPath();
  x.moveTo(cursor + k, baseline - 9 * k);
  x.lineTo(cursor + 6 * k, baseline - 4 * k);
  x.lineTo(cursor + 17 * k, baseline - 17 * k);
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
  // Rows fill what is left rather than sitting on a fixed step, so a short
  // board does not leave a band of dead space above the footer.
  const step = Math.min(96, Math.floor(room / (rows.length || 1)));

  const colRank = left + 44;
  const colUnits = right - 26;
  const colRecord = right - 250;
  const colCapper = left + 118;

  x.textBaseline = "middle";
  x.font = `${snapWeight("ui", 700)} 25px ${fonts.ui}`;
  x.letterSpacing = "3px";
  x.fillStyle = OG.mutedData;
  x.textAlign = "center";
  x.fillText("#", colRank, top + headerH / 2);
  x.textAlign = "left";
  x.fillText("CAPPER", colCapper, top + headerH / 2);
  x.textAlign = "center";
  x.fillText("RECORD", colRecord, top + headerH / 2);
  x.textAlign = "right";
  x.fillText(
    o.metric === "roi" ? "ROI%" : "UNITS",
    colUnits,
    top + headerH / 2,
  );
  x.letterSpacing = "0px";

  x.strokeStyle = OG.line;
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(left, top + headerH);
  x.lineTo(right, top + headerH);
  x.stroke();

  for (const [index, row] of rows.entries()) {
    const y = top + headerH + 14 + index * step + step / 2;
    if (index % 2 === 0) {
      x.fillStyle = OG.card + "99";
      x.beginPath();
      x.roundRect(left, y - step / 2 + 3, right - left, step - 6, 14);
      x.fill();
    }

    x.textAlign = "center";
    x.fillStyle = index < 3 ? MEDAL_COLORS[index]! : OG.mutedData;
    x.font = `${snapWeight("display", 700)} ${Math.round(step * 0.5)}px ${fonts.display}`;
    x.fillText(String(row.rank), colRank, y);

    const tile = Math.round(step * 0.62);
    await drawIdentity(x, row, left + 62, y - tile / 2, tile, fonts);

    x.textAlign = "left";
    x.fillStyle = OG.text;
    const handleSize = fitFont(
      x,
      row.handle,
      colRecord - colCapper - 110,
      Math.round(step * 0.38),
      600,
      "ui",
      fonts,
      16,
    );
    x.font = `${snapWeight("ui", 600)} ${handleSize}px ${fonts.ui}`;
    x.fillText(row.handle, colCapper, y);

    x.textAlign = "center";
    x.fillStyle = OG.mutedData;
    x.font = `${snapWeight("data", 600)} ${Math.round(step * 0.33)}px ${fonts.data}`;
    x.fillText(
      formatRecord(row.record.w, row.record.l, row.record.p),
      colRecord,
      y,
    );

    const figure =
      o.metric === "roi" ? formatRoi(row.roi) : formatUnits(row.units);
    const positive = (o.metric === "roi" ? row.roi : row.units) >= 0;
    x.textAlign = "right";
    x.fillStyle = positive ? OG.win : OG.loss;
    x.font = `${snapWeight("data", 700)} ${Math.round(step * 0.38)}px ${fonts.data}`;
    x.fillText(figure, colUnits, y);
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
  const medalR = 62;
  const medalX = 104;
  const medalY = 168;
  const medal = x.createLinearGradient(
    medalX - medalR,
    medalY - medalR,
    medalX + medalR,
    medalY + medalR,
  );
  medal.addColorStop(0, "#FFFFFF");
  medal.addColorStop(0.45, MEDAL_COLORS[index] ?? MEDAL_COLORS[2]!);
  medal.addColorStop(1, "#6A4A12");
  x.beginPath();
  x.arc(medalX, medalY, medalR, 0, Math.PI * 2);
  x.fillStyle = medal;
  x.fill();
  x.lineWidth = 4;
  x.strokeStyle = "#00000055";
  x.stroke();
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillStyle = "#2A1B02";
  x.font = `${snapWeight("display", 700)} 44px ${fonts.display}`;
  x.fillText(MEDAL_LABELS[index] ?? `${index + 1}`, medalX, medalY + 2);

  /**
   * The tile used to be a fixed 230px, which on the square canvas pushed the
   * bottom two plates through the watermark. It now takes a share of what
   * the head and the footer leave, so portrait and story are unchanged and
   * the square shrinks the logo instead of overflowing.
   */
  const tileTop = headBottom + 22;
  const tile = Math.max(
    120,
    Math.min(
      230,
      Math.round((height - CONTENT_BOTTOM_OFFSET - tileTop) * 0.36),
    ),
  );
  await drawIdentity(x, row, (width - tile) / 2, tileTop, tile, fonts);

  x.textAlign = "center";
  x.textBaseline = "middle";
  const handleY = tileTop + tile + 54;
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
  const gridTop = handleY + 54;
  const gridBottom = height - CONTENT_BOTTOM_OFFSET;
  const gap = 22;
  const cellW = (width - 128 - gap) / 2;
  // No floor: a floor here is what put the plates over the brand line.
  const cellH = Math.min(126, Math.floor((gridBottom - gridTop - gap) / 2));

  // One fitted size shared by every value, sized by the longest, so a long
  // record does not render smaller than the ROI beside it.
  let valueSize = Math.round(cellH * 0.46);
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
  // Six categories fit every size today; computed rather than floored so a
  // seventh could never run through the brand line.
  const step = Math.min(
    92,
    Math.floor((bottom - top - headerH - 14) / (rows.length || 1)),
  );

  const colCategory = left + 18;
  const colCapper = left + 300;
  const colValue = right - 24;

  x.textBaseline = "middle";
  x.font = `${snapWeight("ui", 700)} 25px ${fonts.ui}`;
  x.letterSpacing = "3px";
  x.fillStyle = OG.mutedData;
  x.textAlign = "left";
  x.fillText("CATEGORY", colCategory, top + headerH / 2);
  x.fillText("CAPPER", colCapper, top + headerH / 2);
  x.textAlign = "right";
  x.fillText(
    o.metric === "roi" ? "ROI%" : "UNITS",
    colValue,
    top + headerH / 2,
  );
  x.letterSpacing = "0px";

  x.strokeStyle = OG.line;
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(left, top + headerH);
  x.lineTo(right, top + headerH);
  x.stroke();

  for (const [index, honor] of rows.entries()) {
    const y = top + headerH + 14 + index * step + step / 2;
    drawPanel(
      x,
      left,
      y - step / 2 + 4,
      right - left,
      step - 8,
      brandRamp(x, left, y, right, y),
    );

    x.textAlign = "left";
    x.fillStyle = OG.text;
    const categorySize = fitFont(
      x,
      honor.categoryLabel.toUpperCase(),
      colCapper - colCategory - 40,
      Math.round(step * 0.4),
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
    x.moveTo(colCapper - 22, y - step * 0.26);
    x.lineTo(colCapper - 22, y + step * 0.26);
    x.stroke();

    x.fillStyle = OG.text;
    const handleSize = fitFont(
      x,
      honor.handle,
      colValue - colCapper - 190,
      Math.round(step * 0.34),
      600,
      "ui",
      fonts,
      15,
    );
    x.font = `${snapWeight("ui", 600)} ${handleSize}px ${fonts.ui}`;
    x.fillText(honor.handle, colCapper, y);

    const value =
      o.metric === "roi" ? formatRoi(honor.roi) : formatUnits(honor.units);
    const positive = (o.metric === "roi" ? honor.roi : honor.units) >= 0;
    x.textAlign = "right";
    x.fillStyle = positive ? OG.win : OG.loss;
    x.font = `${snapWeight("data", 700)} ${Math.round(step * 0.38)}px ${fonts.data}`;
    x.fillText(value, colValue - 14, y);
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
