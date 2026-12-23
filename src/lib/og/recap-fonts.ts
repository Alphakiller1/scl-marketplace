/**
 * Which font file backs each face and weight, and how a recap's font string
 * is rewritten to name it.
 *
 * Pure and free of `server-only` so it is testable on its own: the weight
 * mapping is the part that silently degrades the artwork when it is wrong,
 * and a wrong one is invisible until someone looks at a rendered graphic.
 */
import type { Face, RecapFonts } from "@/lib/recap-graphic";

/**
 * `@napi-rs/canvas` resolves a font family but ignores the weight in
 * `ctx.font`, so every face rendered at one weight and the graphic lost the
 * 700/500 contrast it is built on. Each file is therefore registered under
 * its own alias, and the `font` setter is rewritten to name it.
 */
export const FACE_FILES: Record<Face, Record<number, string>> = {
  display: { 600: "BarlowCondensed-SemiBold", 700: "BarlowCondensed-Bold" },
  ui: {
    400: "Barlow-Regular",
    500: "Barlow-Medium",
    600: "Barlow-SemiBold",
    700: "Barlow-Bold",
  },
  data: { 500: "Inter-500", 600: "Inter-600", 700: "Inter-700" },
};

export const recapFontAlias = (face: Face, weight: number) =>
  `SCLRecap-${face}-${weight}`;

/**
 * Sentinel family names. The drawing code builds `"<weight> <size>px <family>"`
 * from whatever `fonts` it is given, so naming the face here lets the setter
 * recover which face was asked for without parsing a CSS font stack.
 */
export const SERVER_RECAP_FONTS: RecapFonts = {
  display: "SCLFACE-display",
  ui: "SCLFACE-ui",
  data: "SCLFACE-data",
};

/** `"700 48px SCLFACE-display"` -> `"48px SCLRecap-display-700"`. */
const FONT_PATTERN = /^\s*(\d{3})\s+([\d.]+)px\s+SCLFACE-(display|ui|data)\s*$/;

export function translateRecapFont(value: string): string | null {
  const match = FONT_PATTERN.exec(value);
  if (!match) return null;
  const [, weightText, size, face] = match;
  const available = Object.keys(FACE_FILES[face as Face]).map(Number);
  const asked = Number(weightText);
  // `snapWeight` already clamps to the weights each face ships, but a caller
  // that bypassed it must not silently fall back to a synthesised face.
  const weight =
    [...available].reverse().find((w) => w <= asked) ?? Math.min(...available);
  return `${size}px ${recapFontAlias(face as Face, weight)}`;
}
