import { formatRecord, formatRoi, formatUnits } from "@/lib/format";
import { OG } from "@/lib/og/tokens";
import {
  adminRecapRangeLabel,
  adminRecapPeriodLabel,
  LEADERBOARD_RECAP_ROWS,
  PODIUM_RECAP_ROWS,
  type AdminRecapData,
  type AdminRecapOptions,
  type AdminRecapRow,
  type AdminHonorRow,
} from "@/lib/admin-recaps";
import {
  createRecapDesign,
  displayValue,
  loadRecapImage,
  recapLogo,
  recapIdentity,
  RECAP_FONTS,
  tone,
  type RecapCanvas,
  type RecapFonts,
  type RecapDesign,
  type RecapImageLoader,
} from "@/lib/recap-design";
import { recapEmblems } from "@/lib/recap-emblems";

export type AdminRecapRenderInput = {
  data: AdminRecapData;
  options: AdminRecapOptions;
  sportLabel: string;
  podiumIndex?: number;
  fonts?: RecapFonts;
};
type Art = ReturnType<typeof recapEmblems>;
const { text: white, mutedData: mist, pinkText: rose } = OG;
/** Inject only backend-specific primitives. The same geometry runs in the studio and on the server. */
export async function renderAdminRecap(
  canvas: RecapCanvas,
  input: AdminRecapRenderInput,
  load: RecapImageLoader = loadRecapImage,
  createPath: (svg: string) => Path2D = (svg) => new Path2D(svg),
) {
  const { data, options: o, sportLabel } = input;
  const design = await createRecapDesign(
    canvas,
    o.format,
    input.fonts ?? RECAP_FONTS,
    createPath,
  );
  const art = recapEmblems(design, createPath);
  design.header(data.today);
  const period = adminRecapPeriodLabel(o.window);
  const range = adminRecapRangeLabel(
    o.window,
    new Date(data.today + "T12:00:00Z"),
  );
  const sport = o.sport === "ALL" ? "ALL SPORTS" : sportLabel.toUpperCase();
  const board = data.rows.slice(0, LEADERBOARD_RECAP_ROWS);
  const index = Math.min(
    Math.max(input.podiumIndex ?? 0, 0),
    PODIUM_RECAP_ROWS - 1,
  );
  const rows =
    o.kind === "honors"
      ? data.honors
      : o.kind === "podium"
        ? board.slice(index, index + 1)
        : board;
  // A lone capper gets the same focal point as a podium card, with
  // only the board's selected ranking metric.
  const single = o.kind === "leaderboard" && board.length === 1;
  if (o.kind === "podium" || single) {
    const place = single ? 0 : index;
    const row = board[place];
    if (!row) throw Error("No capper for the selected podium place.");
    await drawPodium(
      design,
      art,
      row,
      place,
      period,
      range,
      o.sport === "ALL" ? "ALL" : sport,
      load,
      single ? o.metric : undefined,
    );
  } else {
    const honors = o.kind === "honors";
    const { size, txt, begin } = design;
    const hero = size(176, 240, 325),
      mid = begin + hero / 2;
    const title = honors
      ? "MONTHLY HONORS"
      : rows.length
        ? "TOP " + rows.length + " CAPPERS"
        : "LEADERBOARD";
    txt(
      honors ? "AWARDS   /   ALL SPORTS" : sport + "   /   " + period,
      57,
      mid - size(59, 77, 100),
      size(22, 24, 28),
      rose,
      "ui",
      700,
      "left",
      670,
      3,
    );
    txt(
      title,
      54,
      mid - 1,
      size(94, 111, 128),
      white,
      "display",
      700,
      "left",
      size(744, 714, 688),
    );
    txt(
      honors ? data.honorsPeriodLabel.toUpperCase() : range,
      58,
      mid + size(60, 78, 98),
      size(24, 28, 32),
      mist,
      "ui",
      600,
      "left",
      630,
      2,
    );
    art.cup(size(924, 912, 888), mid + 3, size(142, 192, 258));
    await drawTable(design, art, rows, begin + hero, o, load);
  }
  const imported = rows.some(
    (row) => "includesLegacy" in row && row.includesLegacy,
  );
  design.footer(
    rows.length > 0 && rows.every((row) => row.resultsVerified === true),
    imported ? "Includes imported career totals" : "",
  );
  return { rowsDrawn: o.kind === "leaderboard" ? rows.length : 0 };
}

async function drawTable(
  design: RecapDesign,
  art: Art,
  rows: (AdminRecapRow | AdminHonorRow)[],
  top: number,
  o: AdminRecapOptions,
  load: RecapImageLoader,
) {
  const { size, foot, rect, rule, txt, avatar, measure, fitFont } = design;
  const board = o.kind === "leaderboard";
  const th = size(45, 57, 69),
    end = foot - size(20, 33, 52);
  const room = end - top - th;
  const dense = board ? size(124, 158, 205) : size(150, 190, 240);
  /*
   * Row pitch used to stop at full-board spacing however few cappers there
   * were, so a two-row board centred a short table inside 271px of empty
   * canvas (20% of the frame) and a three-row board inside 192px. A sparse
   * table now grows into the room it has, and `grow` scales its contents
   * with it so the rows read deliberate rather than stretched. A board of
   * five or more is already limited by the room, so `grow` is exactly 1 and
   * nothing about the full board moves.
   */
  const step = Math.min(room / Math.max(1, rows.length), dense * 1.75);
  const grow = Math.max(1, step / dense);
  // Whatever is still left over is shared above and below the table.
  const tableTop = top + (room - step * rows.length) / 2;
  /*
   * Records align on their first digit, so wins scan straight down the
   * column while the block stays centred under its heading. Centring each
   * record on its own put the hyphen somewhere different on every row as
   * soon as one capper had a push and another did not.
   */
  const records = rows.map((row) =>
    "record" in row
      ? formatRecord(row.record.w, row.record.l, row.record.p)
      : "",
  );
  const recordPx = size(23, 28, 32) * grow;
  const recordSize = records.reduce(
    (at, value) =>
      value ? Math.min(at, fitFont(value, recordPx, "data", 500, 215)) : at,
    recordPx,
  );
  const recordLeft =
    716 -
    records.reduce(
      (wide, value) => Math.max(wide, measure(value, recordSize, "data", 500)),
      0,
    ) /
      2;
  const label = (str: string, a: number, align: CanvasTextAlign = "left") =>
    txt(
      str,
      a,
      tableTop + th / 2,
      size(18, 21, 23),
      mist,
      "ui",
      700,
      align,
      460,
      2,
    );
  rect(56, tableTop, 968, th, OG.ink700, 8);
  if (board) {
    label("RK", 102, "center");
    label("CAPPER", 153);
    label("RECORD", 716, "center");
  } else {
    label("CATEGORY", 84);
    label("CAPPER", 512);
  }
  label(o.metric === "roi" ? "ROI" : "NET UNITS", 995, "right");
  const logos = await Promise.all(
    rows.map((row) => ("name" in row ? recapLogo(row, load) : null)),
  );
  for (const [i, row] of rows.entries()) {
    const yy = tableTop + th + i * step,
      y = yy + step / 2;
    rect(56, yy, 968, step, i === 0 ? OG.ink700 : i % 2 ? OG.ink900 : OG.card);
    if (i) rule(76, yy, 1004, yy, OG.line, 1.5);
    if ("record" in row) {
      if (i < 3) rect(56, yy + 4, 5, step - 8, [OG.pink, OG.blue, mist][i], 2);
      txt(
        String(i + 1).padStart(2, "0"),
        102,
        y,
        size(25, 29, 34) * grow,
        i === 0 ? rose : i < 3 ? white : mist,
        "data",
        600,
        "center",
        65,
      );
      const side = Math.min(96 * grow, Math.round(step * 0.65));
      const left = 153 + avatar(row, logos[i], 153, y, side) + 20;
      /*
       * Both lines whenever the row can hold them, at type scaled to the
       * row. The fixed 35/26 pair demanded a 110px row, so the ten-row
       * story board - whose own approved mockup carries display name over
       * handle at its 103px pitch - dropped every display name, leaving a
       * board of bare handles. The proportions below reproduce 35/26 at
       * that pitch.
       */
      const { name, handle } = recapIdentity(row);
      if (step >= 84 && handle) {
        const nameSize = Math.min(step * 0.34, 62),
          handleSize = Math.min(step * 0.25, 46);
        // Offsets come off the type, not the row, so the pair stays a block
        // once the sizes reach their ceiling on a tall sparse row.
        txt(
          name,
          left,
          y - handleSize * 0.735,
          nameSize,
          white,
          "ui",
          700,
          "left",
          575 - left,
        );
        txt(
          handle,
          left,
          y + nameSize * 0.685,
          handleSize,
          mist,
          "ui",
          500,
          "left",
          575 - left,
        );
      } else
        txt(
          handle || name,
          left,
          y,
          Math.min(size(28, 33, 35) * grow, 62),
          white,
          "ui",
          600,
          "left",
          575 - left,
        );
      txt(
        records[i],
        recordLeft,
        y,
        recordSize,
        white,
        "data",
        500,
        "left",
        215,
      );
    } else {
      art.icon(
        row.categoryLabel,
        118,
        y,
        Math.min(size(55, 67, 83) * grow, step * 0.76),
      );
      txt(
        row.categoryLabel.toUpperCase(),
        size(175, 181, 192),
        y,
        Math.min(size(34, 41, 48) * grow, step * 0.62),
        white,
        "display",
        700,
        "left",
        size(298, 290, 285),
      );
      txt(
        row.handle,
        512,
        y,
        Math.min(size(26, 29, 33) * grow, step * 0.56),
        white,
        "ui",
        600,
        "left",
        282,
      );
    }
    const roi = o.metric === "roi";
    const value = roi ? displayValue(row.roi, 1) : displayValue(row.units, 2);
    const px = board
      ? size(23, 31, 36) * grow
      : Math.min(size(25, 32, 37) * grow, step * 0.56);
    txt(
      roi ? formatRoi(value) : formatUnits(value),
      995,
      y,
      px,
      tone(value),
      "data",
      600,
      "right",
      177,
    );
  }
}

async function drawPodium(
  design: RecapDesign,
  art: Art,
  row: AdminRecapRow,
  index: number,
  period: string,
  range: string,
  sport: string,
  load: RecapImageLoader,
  singleMetric?: AdminRecapOptions["metric"],
) {
  const { size, begin, foot, txt, identity, metrics } = design;
  const start = begin + size(52, 73, 102);
  txt(
    singleMetric ? "TOP CAPPER" : "TOP 3 CAPPERS",
    540,
    start,
    size(68, 85, 102),
    white,
    "display",
    700,
    "center",
    936,
    2,
  );
  txt(
    [period, range].filter(Boolean).join("   /   "),
    540,
    start + size(53, 66, 83),
    size(22, 25, 30),
    rose,
    "ui",
    700,
    "center",
    900,
    2.2,
  );
  const statsH = singleMetric ? size(117, 153, 210) : size(117, 153, 344),
    statsY = foot - size(25, 39, 60) - statsH;
  const heroTop = start + size(81, 105, 144),
    heroH = statsY - heroTop;
  art.cup(540, heroTop + heroH * 0.36, heroH * 0.61, index + 1);
  identity(
    row,
    await recapLogo(row, load),
    heroTop + heroH * 0.845,
    size(94, 114, 140),
    size(53, 65, 72),
    size(25, 29, 34),
  );
  const { w, l, p } = row.record;
  const units = displayValue(row.units, 2),
    roi = displayValue(row.roi, 1);
  metrics(
    [
      {
        label: p ? "RECORD · W–L–P" : "RECORD · W–L",
        value: formatRecord(w, l, p),
      },
      ...(singleMetric === "roi"
        ? []
        : [{ label: "NET UNITS", value: formatUnits(units), numeric: units }]),
      { label: "SPORTS", value: sport, face: "ui" },
      ...(singleMetric === "units"
        ? []
        : [{ label: "ROI", value: formatRoi(roi), numeric: roi }]),
    ],
    statsY,
    statsH,
    singleMetric ? 3 : size(4, 4, 2),
    singleMetric ? size(23, 31, 36) : size(26, 43, 61),
  );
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
