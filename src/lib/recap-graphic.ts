import {
  RANK_CARD_ALL_SPORTS,
  RANK_CARD_TOP_N,
  findPlacement,
  placementFieldArc,
  placementFieldShare,
  placementId,
  placementRankLabel,
  placementScopeLabel,
  rankCardCategoryHeadline,
  rankCardWindowLabel,
  sortPlacements,
  type RankPlacement,
} from "@/lib/rank-card";
import { SCL_PUBLIC_DOMAIN, SCL_RECAP_PITCH } from "@/lib/brand";
import { formatPct, formatRecord, formatRoi, formatUnits } from "@/lib/format";
import { recapPhotoUrl } from "@/lib/recap-artwork";
import { OG, RECAP_CALENDAR as C } from "@/lib/og/tokens";
import {
  RECAP_PERIOD_WINDOW,
  resolveRecapPeriod,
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
    o.kind === "calendar"
      ? undefined
      : RECAP_PERIOD_WINDOW[resolveRecapPeriod(o.period, data.today)];
  return window ? `${url}?window=${window}` : url;
}

export function recapCaption(
  data: RecapData,
  o: RecapOptions,
  s: RecapSummary,
  sportLabel: string,
) {
  // A rank card's caption is the standing, not the period: the figures on it
  // come from the board, so repeating the recap's own window would describe
  // a different scope from the graphic.
  if (o.kind === "rank") {
    const placement =
      findPlacement(data.placements, o.placement) ??
      sortPlacements(data.placements)[0];
    if (placement) {
      const facts = [
        `${placementRankLabel(placement)} on the SCL leaderboard — ${data.name}`,
        placementScopeLabel(placement),
        `${formatRecord(placement.record.w, placement.record.l, placement.record.p)} W–L${placement.record.p ? "–P" : ""}`,
        `${formatUnits(displayValue(placement.units, 2))} net, ${formatRoi(displayValue(placement.roi, 1))} ROI`,
        `From ${placement.settled} settled ${placement.settled === 1 ? "pick" : "picks"}`,
        s.coverage,
      ].filter(Boolean);
      return [facts.join("\n"), RECAP_PITCH, recapProfileUrl(data, o)].join(
        "\n\n",
      );
    }
  }
  const facts = [
    (o.kind === "picks" ? s.title + " pick log — " : s.title + " recap — ") +
      data.name,
    `${s.start === "1900-01-01" ? "Career" : s.start} to ${s.end > data.today ? data.today : s.end}`,
    o.visible.sport ? sportLabel : "",
    o.visible.record
      ? `${formatRecord(s.stats.wins, s.stats.losses, s.stats.pushes)} W–L${s.stats.pushes ? "–P" : ""}`
      : "",
    o.visible.units ? formatUnits(displayValue(s.stats.units, 2)) + " net" : "",
    o.visible.roi ? formatRoi(displayValue(s.stats.roi, 1)) + " ROI" : "",
    // The log's own claim: how many positions the graphic actually lists,
    // so the post does not read as the whole window when it is a slice.
    o.kind === "picks" && s.picks.length
      ? `Last ${s.picks.length} settled ${s.picks.length === 1 ? "pick" : "picks"} shown`
      : "",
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
  const picks = o.kind === "picks";
  // A rank card falls back to the best standing the capper has when the
  // chosen one is gone - a placement can lapse between opening the studio
  // and exporting, because the board moves under it.
  const placement =
    o.kind === "rank"
      ? (findPlacement(data.placements, o.placement) ??
        sortPlacements(data.placements)[0])
      : undefined;
  const rank = o.kind === "rank" && placement !== undefined;
  const photoUrl = recapPhotoUrl(o.sport, o.visible.sport),
    neutral = recapPhotoUrl("", false);
  let artworkFallback = false;
  /*
   * Stadium artwork sits behind the performance hero, where there is one
   * headline over it. A pick log is a dense table: photography under rows
   * of small type costs legibility and buys nothing, so it draws flat, the
   * way the month calendar does.
   */
  const artwork =
    calendar || picks || rank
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
  if (rank && placement)
    drawRank(
      design,
      data,
      logo,
      placement,
      sortPlacements(data.placements).filter(
        (p) => placementId(p) !== placementId(placement),
      ),
      rankFields(placement),
    );
  else if (picks) drawPicks(design, data, logo, s, sport, fields, o);
  else if (calendar) drawCalendar(design, data, logo, s, sport, fields, o);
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
  o: RecapOptions,
) {
  const showUnits = o.visible.units;
  const month = o.calendarSpan === "month";
  const { size, txt, begin, foot, identity, rect, metrics } = design;
  const side = size(74, 88, 109);
  const stacked = design.needsIdentityRow(data, logo, side);
  const hero = size(176, 240, 325),
    mid = begin + hero / 2;
  txt(
    [sport, month ? "MONTHLY RECAP" : "CALENDAR RECAP"]
      .filter(Boolean)
      .join(" / "),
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
    // A span headline is a date range, not a word: at the month's size it
    // would be fitted down so far that it no longer reads as the headline.
    month ? size(94, 111, 128) : size(62, 73, 84),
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
  /*
   * Positioned by its place in the span, not by its date. A span that
   * crosses a month boundary repeats day numbers - 31 then 1 - and
   * indexing on those stacked the second month on top of the first and
   * left the rest of the grid empty.
   */
  for (const [at, day] of s.days.entries()) {
    const i = at + first,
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

/**
 * One row per pick, read left to right: when it was played, what the pick
 * was, how it settled, and what it returned.
 *
 * The card exists because the performance and calendar recaps both prove a
 * record in aggregate and neither shows the positions behind it. Rows keep
 * one type size across the whole table - a selection too long for its
 * column is cut with an ellipsis rather than fitted down - because a table
 * whose rows each pick their own size reads as a mistake.
 */
function drawPicks(
  design: RecapDesign,
  data: RecapData,
  logo: RecapImage | null,
  s: RecapSummary,
  sport: string,
  fields: Metric[],
  o: RecapOptions,
) {
  const { size, txt, begin, foot, identity, rect, rule, metrics, measure } =
    design;
  const side = size(74, 88, 109);
  const stacked = design.needsIdentityRow(data, logo, side);
  const hero = size(150, 196, 280),
    mid = begin + hero / 2;
  const period =
    o.period === "custom" ? s.start + " - " + s.end : s.title.toUpperCase();
  txt(
    [sport, period].filter(Boolean).join(" / "),
    57,
    mid - size(50, 66, 86),
    size(22, 24, 28),
    OG.pinkText,
    "ui",
    700,
    "left",
    570,
    3,
  );
  txt(
    "PICK LOG",
    54,
    mid - 1,
    size(80, 96, 112),
    OG.text,
    "display",
    700,
    "left",
    stacked ? 920 : size(558, 578, 560),
  );
  txt(
    s.picks.length === 1
      ? "LAST SETTLED PICK"
      : `LAST ${s.picks.length} SETTLED PICKS`,
    stacked ? 1024 : 58,
    stacked ? mid - size(50, 66, 86) : mid + size(52, 68, 86),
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
    tableBottom = summaryY - size(12, 19, 32),
    th = size(40, 52, 68);
  rect(56, top, 968, bottom - top, C.backdrop, 10);
  rect(56, top, 968, th, OG.ink700, 7);
  /*
   * One column grid for all three formats: every canvas is 1080 wide, so
   * the date, result and units columns need no scaling and only the pick
   * itself takes what is left.
   */
  const dateX = 76,
    pickX = 224,
    pickMax = 744 - pickX,
    chip = 92,
    chipX = 760,
    unitsX = 1004;
  const headSize = size(18, 21, 24);
  for (const [label, at, align] of [
    ["DATE", dateX, "left"],
    ["PICK", pickX, "left"],
    ["RESULT", chipX + chip / 2, "center"],
    ["UNITS", unitsX, "right"],
  ] as [string, number, CanvasTextAlign][])
    txt(
      label,
      at,
      top + th / 2,
      headSize,
      OG.text,
      "ui",
      600,
      align,
      align === "left" ? 150 : 130,
      2,
    );
  if (!s.picks.length) {
    txt(
      "No settled picks in this window",
      540,
      (top + th + tableBottom) / 2,
      size(26, 29, 32),
      OG.mutedData,
      "ui",
      600,
      "center",
      880,
    );
    metrics(fields, summaryY, summaryH, 4, size(38, 46, 50));
    return;
  }
  const step = (tableBottom - (top + th)) / s.picks.length;
  const type = Math.min(step * 0.42, size(30, 32, 34)),
    dateType = Math.min(step * 0.34, size(24, 26, 28));
  /** Cut to the column rather than shrink: every row holds one type size. */
  const clip = (value: string, px: number, max: number) => {
    if (measure(value, px, "ui", 600) <= max) return value;
    let cut = value;
    while (cut.length > 1 && measure(cut + "\u2026", px, "ui", 600) > max)
      cut = cut.slice(0, -1);
    return cut.trimEnd() + "\u2026";
  };
  for (const [i, pick] of s.picks.entries()) {
    const y = top + th + step * (i + 0.5);
    if (i) rule(76, top + th + step * i, 1004, top + th + step * i, OG.line, 1);
    const won = pick.outcome === "WIN",
      lost = pick.outcome === "LOSS";
    txt(
      pickDateLabel(pick.date),
      dateX,
      y,
      dateType,
      OG.mutedData,
      "data",
      600,
      "left",
      148,
    );
    txt(
      clip(pick.selection, type, pickMax),
      pickX,
      y,
      type,
      OG.text,
      "ui",
      600,
      "left",
      pickMax,
    );
    const h = Math.min(step - 10, type * 1.7);
    rect(
      chipX,
      y - h / 2,
      chip,
      h,
      won ? C.winCell : lost ? C.lossCell : C.pushCell,
      7,
      won ? OG.win : lost ? OG.lossOnTint : OG.push,
    );
    txt(
      won ? "W" : lost ? "L" : "P",
      chipX + chip / 2,
      y,
      type,
      won ? OG.win : lost ? OG.lossOnTint : OG.push,
      "ui",
      700,
      "center",
      chip - 16,
    );
    const net = displayValue(pick.profitUnits, 2);
    txt(
      formatUnits(net),
      unitsX,
      y,
      type,
      tone(net),
      "data",
      600,
      "right",
      140,
    );
  }
  /*
   * Four columns, not the calendar's three. A pick log carries record, net
   * units, win rate and ROI, and at three across the fourth wrapped onto a
   * second row the strip has no height for, printing labels over values.
   */
  metrics(fields, summaryY, summaryH, 4, size(38, 46, 50));
}
/** "DEC 26" - the month and day a pick was played, in the recap's own year. */
function pickDateLabel(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })
    .format(new Date(date + "T12:00:00Z"))
    .toUpperCase();
}
/*
 * The rank card. Flat like the calendar and the pick log: the claim is one
 * big number, and photography behind it buys nothing.
 *
 * Three things always appear together, because a rank without them is a
 * boast rather than a fact: the place, the size of the field it was taken
 * from ("of 112"), and the sample behind it. The sample matters most here -
 * the publishable floor is 10 settled picks, so a win-rate rank can rest on
 * ten results and the reader is entitled to see that.
 */
/*
 * The place, drawn as a dial.
 *
 * The first cut set the numeral alone in the middle of a field three times
 * its height and left the rest flat black: the claim was the dullest thing
 * on a card whose only job is to carry it. The arc is not ornament - it is
 * the two numbers already printed, rank and pool, drawn to scale, so #1 of
 * 43 closes the ring and #19 of 24 visibly does not. It fills with the
 * pink->blue brand ramp, the one gradient the design contract allows.
 */
function rankDial(
  design: RecapDesign,
  cx: number,
  cy: number,
  radius: number,
  placement: RankPlacement,
) {
  const { x, ramp, txt } = design;
  // Everything inside scales off the radius. Fixed type in a ring that
  // resizes per format left the numeral swimming in the middle of the
  // dial on portrait and crowding it on square.
  const band = Math.round(radius * 0.088);
  x.save();
  // Two hairline halos give the dial an edge to sit against; a lone thin
  // ring reads as a stray stroke on a flat field.
  for (const [i, tint] of [OG.line, OG.line + "80"].entries()) {
    x.beginPath();
    x.arc(cx, cy, radius + band / 2 + radius * 0.07 * (i + 1), 0, Math.PI * 2);
    x.lineWidth = 1.4;
    x.strokeStyle = tint;
    x.stroke();
  }
  x.beginPath();
  x.arc(cx, cy, radius, 0, Math.PI * 2);
  x.lineWidth = band;
  x.strokeStyle = OG.line;
  x.stroke();
  const arc = placementFieldArc(placement);
  if (arc > 0) {
    x.beginPath();
    // From twelve o'clock, clockwise - the direction a position is read.
    x.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + arc * Math.PI * 2);
    x.lineWidth = band;
    x.lineCap = "round";
    x.strokeStyle = ramp(cx - radius, cx + radius);
    x.stroke();
  }
  x.restore();

  const inner = radius * 2 - band * 2 - radius * 0.2;
  txt(
    "#" + placement.rank,
    cx,
    cy - radius * 0.09,
    radius * 0.82,
    OG.text,
    "display",
    700,
    "center",
    inner,
  );
  // The pool rides under the number inside the ring, so the whole claim -
  // place, field, direction - resolves in one fixation instead of three.
  txt(
    "OF " + placement.pool + " RANKED",
    cx,
    cy + radius * 0.33,
    Math.min(radius * 0.145, 28),
    OG.mutedData,
    "ui",
    700,
    "center",
    inner,
    2,
  );
}

function drawRank(
  design: RecapDesign,
  data: RecapData,
  logo: RecapImage | null,
  placement: RankPlacement,
  others: RankPlacement[],
  fields: Metric[],
) {
  const { size, txt, begin, foot, identity, metrics, rect, ramp } = design;
  const side = size(74, 88, 109);
  const perSport =
    placement.sport !== RANK_CARD_ALL_SPORTS ? placement.sport : "";
  const head = begin + size(30, 38, 48);
  txt(
    [perSport, "SCL LEADERBOARD"].filter(Boolean).join(" / "),
    57,
    head,
    size(22, 24, 28),
    OG.pinkText,
    "ui",
    700,
    "left",
    520,
    3,
  );
  // Identity rides the eyebrow line, which frees the whole middle of the
  // card for the place. The other cards fill that space with artwork, a
  // grid or a table; this one has only the claim, so the claim gets it.
  identity(data, logo, head, side, size(32, 37, 41), size(22, 23, 26), true);

  const summaryH = fields.length ? size(101, 138, 195) : 0,
    bottom = foot - size(15, 30, 60),
    summaryY = bottom - summaryH;
  const top = head + side / 2 + size(26, 34, 44);
  const extras = others.slice(0, 3);
  const rowH = size(46, 50, 56),
    rowGap = size(8, 9, 10);
  const extrasH = extras.length
    ? size(30, 34, 38) + extras.length * (rowH + rowGap) + size(16, 18, 22)
    : 0;

  // The place sits on the same panel the metric strip uses - ink, hairline
  // edge, brand bar across the top - so the card reads as stacked surfaces
  // rather than one number adrift in black.
  const plateY = top,
    plateH = summaryY - top - extrasH - size(12, 16, 20);
  rect(56, plateY, 968, plateH, OG.ink900 + "fa", 18, OG.line);
  rect(76, plateY, 928, 4, ramp(76, 1004));

  /*
   * The block is centred in the plate, not pinned to its edges. Anchoring
   * the category to the top and the scope to the bottom left a void either
   * side of the dial on every format, which is the emptiness this card was
   * redrawn to get rid of.
   */
  const share = placementFieldShare(placement);
  const catH = size(30, 34, 40),
    shareH = share == null ? 0 : size(22, 24, 27),
    scopeH = size(21, 23, 26);
  const gapCat = size(28, 32, 38),
    gapShare = size(34, 40, 46),
    gapScope = size(26, 30, 34);
  const spare =
    plateH -
    size(40, 46, 54) * 2 -
    catH -
    gapCat -
    (share == null ? 0 : gapShare + shareH) -
    gapScope -
    scopeH;
  const radius = Math.max(
    size(94, 104, 116),
    Math.min(spare / 2, size(168, 188, 212)),
  );
  const blockH =
    catH +
    gapCat +
    radius * 2 +
    (share == null ? 0 : gapShare + shareH) +
    gapScope +
    scopeH;
  let cursor = plateY + (plateH - blockH) / 2;
  txt(
    rankCardCategoryHeadline(placement.category),
    540,
    cursor + catH / 2,
    catH,
    OG.text,
    "display",
    700,
    "center",
    880,
  );
  cursor += catH + gapCat;
  const cy = cursor + radius;
  rankDial(design, 540, cy, radius, placement);
  cursor += radius * 2;
  if (share != null) {
    cursor += gapShare;
    txt(
      "TOP " + share + "% OF THE FIELD",
      540,
      cursor + shareH / 2,
      shareH,
      OG.pinkText,
      "ui",
      700,
      "center",
      880,
      2,
    );
    cursor += shareH;
  }
  cursor += gapScope;
  txt(
    [perSport, rankCardWindowLabel(placement.window).toUpperCase()]
      .filter(Boolean)
      .join(" · "),
    540,
    cursor + scopeH / 2,
    scopeH,
    OG.mutedData,
    "ui",
    700,
    "center",
    880,
    2,
  );

  // Everywhere else the capper also places. Listing them is honest in both
  // directions: it shows the full set of claims rather than one cherry, and
  // it makes the chosen card's scope obviously one of several. Each gets a
  // cell of its own - as bare rows they read as a log, not as credentials.
  if (extras.length) {
    const listTop = summaryY - extrasH + size(6, 8, 10);
    txt(
      "ALSO TOP " + RANK_CARD_TOP_N,
      56,
      listTop,
      size(18, 20, 22),
      OG.mutedData,
      "ui",
      700,
      "left",
      400,
      2,
    );
    extras.forEach((extra, i) => {
      const y = listTop + size(26, 30, 34) + i * (rowH + rowGap);
      rect(56, y, 968, rowH, OG.ink700, 12);
      rect(74, y + rowH / 2 - size(11, 12, 13), 4, size(22, 24, 26), OG.pink);
      txt(
        placementRankLabel(extra),
        96,
        y + rowH / 2,
        size(23, 25, 28),
        OG.text,
        "data",
        700,
        "left",
        260,
      );
      txt(
        placementScopeLabel(extra),
        994,
        y + rowH / 2,
        size(21, 23, 25),
        OG.mutedData,
        "ui",
        600,
        "right",
        620,
      );
    });
  }
  metrics(fields, summaryY, summaryH, 4, size(38, 46, 50));
}

/*
 * The four figures under a rank, all from the same board row.
 *
 * None of these come from the recap's own period. A placement is a line on
 * one board - "ROI, NBA, past 30 days" - and mixing in a career record would
 * make the card claim a career rank by juxtaposition. The ranked value leads,
 * then the sample: the publishable floor is 10 settled picks, so "#3 in win
 * rate" can stand on ten results, and a card that hid that would claim more
 * than the board does.
 */
function rankFields(placement: RankPlacement): Metric[] {
  const { w, l, p } = placement.record;
  const units = displayValue(placement.units, 2);
  const value =
    placement.category === "units"
      ? formatUnits(units)
      : placement.category === "roi"
        ? formatRoi(displayValue(placement.roi, 1))
        : formatPct(placement.winPct);
  return [
    {
      label: rankCardCategoryHeadline(placement.category),
      value,
      numeric: placement.category === "winPct" ? undefined : placement.value,
    },
    { label: "SETTLED PICKS", value: String(placement.settled) },
    {
      label: p ? "RECORD \u00b7 W\u2013L\u2013P" : "RECORD \u00b7 W\u2013L",
      value: formatRecord(w, l, p),
    },
    { label: "NET UNITS", value: formatUnits(units), numeric: units },
  ];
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
