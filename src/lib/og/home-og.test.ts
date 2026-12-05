import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { buildCapperHandleMetadata } from "@/lib/capper-profile-seo";

const root = process.cwd();
const read = (relative: string) =>
  fs.readFileSync(path.join(root, relative), "utf8");

const rootLayout = read("src/app/layout.tsx");
const homePage = read("src/app/(marketing)/page.tsx");

/**
 * The share card for the main URL.
 *
 * The home page pointed its OG image at `/api/og/capper/demo_capper` — a SEED
 * handle. `ensure-owner-admin` disables `@scl.local` accounts in production, so
 * the capper route found nothing and rendered its "Capper not found" fallback.
 * Every share of sportscappersleaderboard.com unfurled as a broken page.
 */

test("the home page shares the brand card, never a capper's", () => {
  // The ASSIGNMENT, not any mention: the comment above it names the broken
  // route on purpose, so a bare substring search would match the explanation
  // of the bug rather than the bug.
  const assigned = homePage.match(/const ogImage = `\$\{base\}([^`]*)`/);
  assert.ok(assigned, "home page no longer assigns an OG image");
  assert.equal(assigned[1], "/api/og/home");
});

test("every route without its own card inherits the brand card", () => {
  // Declared at the ROOT layout, so /leaderboard, /packages and /picks stop
  // sharing with no image at all.
  assert.match(rootLayout, /openGraph:/);
  assert.match(rootLayout, /"\/api\/og\/home"/);
  assert.match(rootLayout, /card: "summary_large_image"/);
  // metadataBase is what makes the relative path absolute; iMessage and Slack
  // drop a relative og:image outright.
  assert.match(rootLayout, /metadataBase: new URL\(appUrl\(\)\)/);
});

test("a capper profile still overrides with its own card", () => {
  const meta = buildCapperHandleMetadata("someone");
  const image = meta.openGraph?.images;
  assert.ok(Array.isArray(image) && image.length > 0);
  const url = String(
    (image[0] as { url?: unknown }).url ?? (image[0] as unknown),
  );
  assert.match(url, /\/api\/og\/capper\/someone$/);
});

test("the brand card route is static and cached", () => {
  const route = read("src/app/api/og/home/route.tsx");
  // No params, no fetch of site data: a card that cannot 404 is the whole fix.
  assert.doesNotMatch(route, /prisma|payload|params/i);
  assert.match(route, /s-maxage=\d+/);
  // satori does not synthesise obliques — the italic tagline needs the real
  // font file or it renders upright.
  assert.match(route, /style: "italic"/);
  // Fonts come off disk. A share card that reaches a third-party font host at
  // render time fails exactly when somebody is sharing the link.
  assert.doesNotMatch(route, /https?:\/\//);
  for (const file of [
    "data/og/fonts/barlow-condensed-latin-700.ttf",
    "data/og/fonts/barlow-condensed-latin-700-italic.ttf",
  ]) {
    assert.match(route, new RegExp(file.replace(/[/.]/g, "\$&")));
    assert.ok(fs.existsSync(path.join(root, file)), `${file} is not bundled`);
  }
});

test("the card is the size every unfurl reads", () => {
  const card = read("src/lib/og/home-og-card.tsx");
  assert.match(card, /width: 1200/);
  assert.match(card, /height: 630/);
  // Self-contained: `honor-neon-trophy` was deleted when the honors card moved
  // to the owner's raster plate, so this card owns its artwork.
  assert.doesNotMatch(card, /honor-neon-trophy/);
});
