import { OG } from "@/lib/og/tokens";
import { formatOdds } from "@/lib/format";
import { recapPhotoUrl } from "@/lib/recap-artwork";
import {
  createRecapDesign,
  loadRecapImage,
  recapLogo,
  resolveRecapFonts,
  type RecapImage,
} from "@/lib/recap-design";
import type { RecapOptions } from "@/lib/recaps";
import { getLeagueIdentity, leagueMarkInitials } from "@/lib/leagues";
import { leagueMarkSrc } from "@/lib/mark-manifest";
import { receiptTeam } from "@/lib/receipt-team";
import {
  receiptDetails,
  receiptSlides,
  type SocialReceipt,
} from "@/lib/social-receipt";

// Remote marks must pass through the same-origin optimizer to keep PNG export readable.
async function mark(src?: string) {
  if (!src) return null;
  const url = src.startsWith("/")
    ? src
    : "/_next/image?url=" + encodeURIComponent(src) + "&w=128&q=75";
  return loadRecapImage(url).catch(() => null);
}

async function marks(leg: SocialReceipt["legs"][number]) {
  const team = receiptTeam(leg);
  const league = getLeagueIdentity(leg.league || leg.sport);
  const [leagueImage, teamImage] = await Promise.all([
    mark(leagueMarkSrc(league.key) ?? league.logoUrl),
    mark(team?.logoUrl),
  ]);
  return [
    { image: leagueImage, label: leagueMarkInitials(league) },
    ...(team ? [{ image: teamImage, label: team.abbr }] : []),
  ];
}

export async function renderReceipt(
  canvas: HTMLCanvasElement,
  r: SocialReceipt,
  format: RecapOptions["format"],
  page: number,
) {
  const { rows, title, metrics, book, trust } = receiptDetails(r);
  const slides = receiptSlides(rows.length);
  const { start, end } = slides[page]!;
  const visible = rows.slice(start, end);
  const sport = rows.every((l) => l.sport === rows[0]!.sport)
    ? rows[0]!.sport
    : "ALL";
  const [d, logo, photo, icons] = await Promise.all([
    createRecapDesign(
      canvas,
      format,
      resolveRecapFonts(),
      (svg) => new Path2D(svg),
    ),
    recapLogo(r, loadRecapImage),
    loadRecapImage(recapPhotoUrl(sport, true)).catch(() => null),
    Promise.all(visible.map(marks)),
  ]);
  const { x, begin, foot, txt, rect, size, rule } = d;
  d.header(r.today, photo);
  const single = rows.length === 1;
  const outcomeColor =
    r.outcome === "WIN"
      ? OG.win
      : r.outcome === "LOSS"
        ? OG.lossOnTint
        : OG.text;
  const heading = single ? "PICK RECEIPT" : title.toUpperCase();
  const slideLabel =
    slides.length > 1 ? `  ·  ${page + 1}/${slides.length}` : "";
  const hero = size(185, 245, 338);
  const bottom = foot - size(58, 84, 122);
  const metricH = size(132, 166, 204);
  const panelTop = begin + hero;
  const panelH = bottom - metricH - panelTop - size(16, 20, 26);
  d.identity(
    r,
    logo,
    begin + hero * 0.31,
    size(63, 79, 108),
    size(44, 54, 66),
    30,
  );
  txt(
    heading + slideLabel,
    56,
    begin + hero * 0.75,
    size(69, 84, 98),
    OG.text,
    "display",
    700,
    "left",
    685,
  );
  const badgeH = size(54, 65, 74);
  rect(
    769,
    begin + hero * 0.75 - badgeH / 2,
    255,
    badgeH,
    OG.bg + "e8",
    badgeH / 2,
    outcomeColor + "aa",
  );
  txt(
    r.outcome,
    896,
    begin + hero * 0.75,
    size(26, 31, 36),
    outcomeColor,
    "ui",
    700,
    "center",
    222,
    2,
  );

  rect(56, panelTop, 968, panelH, OG.ink900 + "f5", 20, OG.line);
  function drawMark(
    image: RecapImage | null,
    label: string,
    cx: number,
    cy: number,
    side: number,
  ) {
    if (image && image.naturalWidth && image.naturalHeight) {
      const scale = side / Math.max(image.naturalWidth, image.naturalHeight);
      const w = image.naturalWidth * scale,
        h = image.naturalHeight * scale;
      x.drawImage(image, cx - w / 2, cy - h / 2, w, h);
    } else {
      rect(cx - side / 2, cy - side / 2, side, side, OG.ink700, side * 0.25);
      txt(label, cx, cy, side * 0.4, OG.text, "ui", 700, "center", side * 0.88);
    }
  }
  const columns = Math.max(...icons.map((row) => row.length));
  const rowH = panelH / visible.length;
  visible.forEach((leg, i) => {
    const y = panelTop + rowH * i;
    if (i) rule(84, y, 996, y);
    const symbols = icons[i]!;
    const side = single ? rowH * 0.205 : Math.min(rowH * 0.5, 66);
    const center = y + rowH * 0.5;
    symbols.forEach(({ image, label }, j) =>
      drawMark(
        image,
        label,
        single
          ? 540 + (j - (symbols.length - 1) / 2) * side * 1.24
          : 84 + side / 2 + (j + (columns - symbols.length) / 2) * (side + 8),
        single ? y + rowH * 0.2 : center,
        side,
      ),
    );
    const left = single ? 540 : 84 + (side + 8) * columns + 12;
    const max = single ? 900 : 844 - left;
    const align = single ? "center" : "left";
    const dense = !single && rowH < 122;
    const context = leg.context.toUpperCase();
    const info = [dense ? context : "", leg.subtitle]
      .filter(Boolean)
      .join(" · ");
    if (!dense)
      txt(
        context,
        left,
        y + rowH * (single ? 0.395 : 0.22),
        single ? size(25, 30, 34) : Math.min(rowH * 0.15, 26),
        OG.pinkText,
        "ui",
        700,
        align,
        max,
        1.4,
      );
    const cy = y + rowH * (single ? 0.6 : dense ? 0.36 : 0.5);
    const px = single ? size(87, 100, 119) : Math.min(rowH * 0.32, 59);
    const words = leg.title.split(" ");
    if (
      !dense &&
      words.length > 1 &&
      d.measure(leg.title, px, "display", 700) > max * 1.38
    ) {
      let cut = 1;
      for (let j = 2; j < words.length; j++)
        if (
          Math.abs(words.slice(0, j).join(" ").length - leg.title.length / 2) <
          Math.abs(words.slice(0, cut).join(" ").length - leg.title.length / 2)
        )
          cut = j;
      const lineH = Math.min(px * 0.75, rowH * (single ? 0.15 : 0.19));
      [words.slice(0, cut), words.slice(cut)].forEach((line, k) =>
        txt(
          line.join(" "),
          left,
          cy + (k - 0.5) * lineH,
          lineH * 0.94,
          OG.text,
          "display",
          700,
          align,
          max,
        ),
      );
    } else txt(leg.title, left, cy, px, OG.text, "display", 700, align, max);
    txt(
      info,
      left,
      y + rowH * (single ? 0.84 : 0.79),
      single ? size(28, 32, 38) : Math.min(rowH * 0.22, 27),
      OG.mutedData,
      "ui",
      600,
      align,
      single ? 900 : 844 - left,
    );
    if (!single)
      txt(
        formatOdds(leg.oddsAmerican),
        995,
        center,
        Math.min(rowH * 0.29, 42),
        OG.text,
        "data",
        600,
        "right",
        132,
      );
  });
  d.metrics(metrics, bottom - metricH, metricH, 3, size(50, 60, 72));
  const meta = [trust, book].filter(Boolean).join("   ·   ").toUpperCase();
  rect(0, bottom + 8, 1080, foot - bottom - 8, OG.bg + "ad");
  txt(
    meta,
    540,
    (bottom + foot) / 2 + 4,
    size(22, 25, 29),
    OG.text,
    "ui",
    700,
    "center",
    930,
    2,
  );
  d.footer(false);
}
