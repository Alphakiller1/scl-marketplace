import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

import { HOME_OG_SIZE, HomeOgCard } from "@/lib/og/home-og-card";

/**
 * The share card for the site itself.
 *
 * Deliberately data-free: the home page used to point its OG image at
 * `/api/og/capper/demo_capper` to avoid a leaderboard scan on every unfurl, but
 * that seed handle does not exist in production, so the main URL unfurled as
 * "Capper not found". A card built from brand marks alone cannot 404, cannot go
 * stale, and costs no query.
 *
 * Fonts are read from `data/og/fonts`, not fetched from a CDN — the same choice
 * the honor artwork makes. A share card that depends on a third-party font host
 * at render time fails exactly when someone is sharing the link.
 */

/** Static art — cache it hard. A day at the edge, a week while revalidating. */
const CACHE = "public, s-maxage=86400, stale-while-revalidate=604800";

let fonts: Promise<{ normal: Buffer; italic: Buffer }> | null = null;

function loadFonts() {
  fonts ??= Promise.all([
    readFile(
      join(process.cwd(), "data/og/fonts/barlow-condensed-latin-700.ttf"),
    ),
    readFile(
      join(
        process.cwd(),
        "data/og/fonts/barlow-condensed-latin-700-italic.ttf",
      ),
    ),
  ])
    .then(([normal, italic]) => ({ normal, italic }))
    .catch((error: unknown) => {
      // Never cache a failure: a transient read would otherwise poison every
      // later unfurl for the life of the worker.
      fonts = null;
      throw error;
    });
  return fonts;
}

export async function GET() {
  const { normal, italic } = await loadFonts();

  return new ImageResponse(<HomeOgCard />, {
    ...HOME_OG_SIZE,
    fonts: [
      {
        name: "Barlow Condensed",
        data: new Uint8Array(normal).buffer,
        style: "normal",
        weight: 700,
      },
      // satori does not synthesise obliques: without the real italic file the
      // tagline silently renders upright.
      {
        name: "Barlow Condensed",
        data: new Uint8Array(italic).buffer,
        style: "italic",
        weight: 700,
      },
    ],
    headers: { "Cache-Control": CACHE },
  });
}
