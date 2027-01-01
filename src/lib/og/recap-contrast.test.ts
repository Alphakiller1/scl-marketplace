import assert from "node:assert/strict";
import test from "node:test";
import { OG, RECAP_CALENDAR } from "@/lib/og/tokens";

/**
 * Recap graphics are published to social feeds, where nobody can zoom, pick a
 * theme, or ask the page for a better colour. Every pair the canvas renderer
 * draws is checked here against WCAG 2.1 AA so a palette change cannot quietly
 * make a stat unreadable. Ratios were confirmed against rendered PNGs, not
 * only against the tokens.
 */

const channel = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (fg: string, bg: string) => {
  const a = luminance(fg),
    b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};
/** Flatten an 8-digit hex over an opaque base, the way the canvas composites. */
const over = (fg: string, base: string) => {
  const alpha = parseInt(fg.slice(7, 9), 16) / 255;
  return (
    "#" +
    rgb(fg)
      .map((v, i) =>
        Math.round(v * alpha + rgb(base)[i] * (1 - alpha))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
};

const CARD = OG.card;
const INK = OG.bg;
// 4.5:1 for body text, 3:1 for the oversized display values (WCAG 1.4.3).
const captionSurface = over(OG.bg + "f5", "#ffffff");
const photoSurface = over(
  OG.text + "0e",
  over(OG.bg + "77", over(OG.bg + "55", "#ffffff")),
);
const panelSurface = over(OG.ink900 + "fa", "#ffffff");
const PAIRS: [string, string, string, number][] = [
  ["photo headline and identity", OG.text, photoSurface, 4.5],
  ["photo period", OG.pinkInk, photoSurface, 4.5],
  ["photographic footer disclaimer", OG.mutedData, captionSurface, 4.5],
  ["photographic footer check", OG.win, captionSurface, 4.5],
  ["masthead", OG.text, captionSurface, 4.5],
  ["metric label", OG.mutedData, panelSurface, 4.5],
  ["metric value", OG.text, panelSurface, 4.5],
  ["metric positive", OG.win, panelSurface, 4.5],
  ["metric negative", OG.lossOnTint, panelSurface, 4.5],
  ["calendar day on a win", OG.text, RECAP_CALENDAR.winCell, 4.5],
  ["calendar day on a loss", OG.text, RECAP_CALENDAR.lossCell, 4.5],
  ["calendar empty date", OG.mutedData, RECAP_CALENDAR.emptyCell, 4.5],
  ["table heading", OG.mutedData, OG.ink700, 4.5],
  ["table record and weekday", OG.text, OG.ink700, 4.5],
  ["first rank", OG.pinkText, OG.ink700, 4.5],
  ["ranked result, positive", OG.win, OG.ink700, 4.5],
  ["ranked result, negative", OG.lossOnTint, OG.ink700, 4.5],
  ["calendar weekday", OG.mutedData, RECAP_CALENDAR.backdrop, 4.5],
  ["calendar day number on a win", OG.mutedData, RECAP_CALENDAR.winCell, 4.5],
  ["calendar day number on a loss", OG.mutedData, RECAP_CALENDAR.lossCell, 4.5],
  ["calendar win units", OG.win, RECAP_CALENDAR.winCell, 4.5],
  ["calendar loss units", OG.lossOnTint, RECAP_CALENDAR.lossCell, 4.5],
  ["calendar push units", OG.text, RECAP_CALENDAR.pushCell, 4.5],
  // The rank card's eyebrow and list heading sit on the body; everything
  // else moved onto surfaces when the place became a dial - the claim on
  // the same ink panel the metric strip uses, and each "also top 20" row
  // in its own ink700 cell. The share line is the one new colour pairing:
  // brand pink on that panel, which is the card's loudest text.
  ["rank eyebrow", OG.pinkText, CARD, 4.5],
  ["rank also-top heading", OG.mutedData, CARD, 4.5],
  ["rank category", OG.text, panelSurface, 4.5],
  ["rank place", OG.text, panelSurface, 4.5],
  ["rank field size", OG.mutedData, panelSurface, 4.5],
  ["rank field share", OG.pinkText, panelSurface, 4.5],
  ["rank window", OG.mutedData, panelSurface, 4.5],
  ["rank also-top place", OG.text, OG.ink700, 4.5],
  ["rank also-top scope", OG.mutedData, OG.ink700, 4.5],
  // The pick log draws its rows straight on the panel backdrop rather than
  // in tinted cells, and marks a push with grey rather than the calendar's
  // white, so these four pairs are the log's own.
  ["pick log date", OG.mutedData, RECAP_CALENDAR.backdrop, 4.5],
  ["pick log selection", OG.text, RECAP_CALENDAR.backdrop, 4.5],
  ["pick log units won", OG.win, RECAP_CALENDAR.backdrop, 4.5],
  ["pick log units lost", OG.lossOnTint, RECAP_CALENDAR.backdrop, 4.5],
  ["pick log push mark", OG.push, RECAP_CALENDAR.pushCell, 4.5],
  ["calendar summary label", OG.pinkText, RECAP_CALENDAR.backdrop, 4.5],
  ["calendar month heading", OG.text, RECAP_CALENDAR.backdrop, 3],
  ["calendar handle", OG.text, RECAP_CALENDAR.backdrop, 4.5],
  ["calendar sport label", OG.pinkText, CARD, 4.5],
  // The watermark lost its pill: on the calendar it sits on the bare card,
  // and on a photographic layout on a soft 80% band. The band's worst case
  // is the brightest possible photograph under it, so that is what is
  // asserted here rather than the dark artwork we happen to ship.
  ["calendar watermark", OG.mutedData, CARD, 4.5],
  [
    "watermark over artwork, worst case",
    OG.mutedData,
    over("#04070fcc", "#ffffff"),
    4.5,
  ],
  ["calendar disclaimer", OG.muted, CARD, 4.5],
  ["calendar url", OG.text, CARD, 4.5],
  // The tinted pill is gone, so the trust label now sits on the bare surface.
  ["calendar trust label", OG.win, CARD, 4.5],
  ["panel label", OG.pinkText, over(CARD + "e6", INK), 4.5],
  ["panel value", OG.text, over(CARD + "e6", INK), 3],
  ["panel value, winning", OG.win, over(CARD + "e6", INK), 3],
  ["panel value, losing", OG.loss, over(CARD + "e6", INK), 3],
  // The footer scrim is what makes these two safe over photographic artwork.
  ["footer disclaimer", OG.muted, INK, 4.5],
  ["footer url", OG.text, INK, 4.5],
  ["footer trust label", OG.win, INK, 4.5],
  // A record that is not wholly SCL-verified says so in muted grey, with
  // no check, and an all-time recap discloses imported totals the same way.
  ["footer trust label, unverified", OG.mutedData, INK, 4.5],
  ["footer coverage note", OG.mutedData, INK, 4.5],
];

test("every recap text pair clears WCAG 2.1 AA", () => {
  const failures = PAIRS.filter(
    ([, fg, bg, need]) => contrast(fg, bg) < need,
  ).map(
    ([what, fg, bg, need]) =>
      `${what}: ${fg} on ${bg} is ${contrast(fg, bg).toFixed(2)}:1, needs ${need}:1`,
  );
  assert.deepEqual(failures, []);
});

test("losing days read as clearly as winning days", () => {
  const win = contrast(OG.win, RECAP_CALENDAR.winCell);
  const loss = contrast(OG.lossOnTint, RECAP_CALENDAR.lossCell);
  assert(
    Math.abs(win - loss) < 0.75,
    `a loss cell at ${loss.toFixed(2)}:1 should read like a win cell at ${win.toFixed(2)}:1`,
  );
  // The brand red itself is why the tinted cell needs its own value.
  assert(
    contrast(OG.loss, RECAP_CALENDAR.lossCell) < 4.5,
    "if brand red now passes on its own tint, drop lossOnTint",
  );
});
