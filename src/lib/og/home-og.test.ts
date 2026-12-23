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

/** Where the owner's artwork lives, and the path every unfurl resolves. */
const SHARE_CARD = "/assets/scl/share-card.png";
const SHARE_CARD_FILE = path.join(root, "public", SHARE_CARD);

/**
 * The share card for the main URL.
 *
 * The home page pointed its OG image at `/api/og/capper/demo_capper` — a SEED
 * handle. `ensure-owner-admin` disables `@scl.local` accounts in production, so
 * the capper route found nothing and rendered its "Capper not found" fallback.
 * Every share of sportscappersleaderboard.com unfurled as a broken page.
 *
 * The replacement was a generated `next/og` card; the owner then supplied the
 * real brand artwork, so the card IS the artwork — a static file, which costs
 * no function invocation per unfurl and has nothing to fail at render time.
 */

test("the home page shares the brand card, never a capper's", () => {
  // The ASSIGNMENT, not any mention: the comment above it names the broken
  // route on purpose, so a bare substring search would match the explanation
  // of the bug rather than the bug.
  const assigned = homePage.match(/const ogImage = `\$\{base\}([^`]*)`/);
  assert.ok(assigned, "home page no longer assigns an OG image");
  assert.equal(assigned[1], SHARE_CARD);
});

test("every route without its own card inherits the brand card", () => {
  // Declared at the ROOT layout, so /leaderboard, /packages and /picks stop
  // sharing with no image at all.
  assert.match(rootLayout, /openGraph:/);
  assert.match(rootLayout, new RegExp(`"${SHARE_CARD}"`));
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

test("the artwork ships, and is the size every unfurl reads", () => {
  assert.ok(
    fs.existsSync(SHARE_CARD_FILE),
    "public/assets/scl/share-card.png is not in the repo — the unfurl 404s",
  );
  const file = fs.readFileSync(SHARE_CARD_FILE);

  // A real PNG, not a renamed file: the 8-byte signature, then IHDR.
  assert.deepEqual(
    [...file.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    "share card is not a PNG",
  );
  assert.equal(file.subarray(12, 16).toString("ascii"), "IHDR");

  // 1200x630 is the ratio Slack, X and iMessage crop to. Anything else gets
  // letterboxed or cut, which is what a share card must never be.
  assert.equal(file.readUInt32BE(16), 1200, "share card width");
  assert.equal(file.readUInt32BE(20), 630, "share card height");

  // Every platform caps the fetch; well inside X's 5MB and Facebook's 8MB.
  assert.ok(
    file.length < 2_000_000,
    `share card is ${file.length} bytes — too heavy to unfurl reliably`,
  );
});

test("nothing still points at the generated card that was removed", () => {
  // The route and its satori card are gone. A stale reference would 404 the
  // unfurl again — the exact failure this whole change exists to end.
  assert.doesNotMatch(rootLayout, /api\/og\/home/);
  assert.doesNotMatch(homePage, /api\/og\/home/);
  assert.ok(!fs.existsSync(path.join(root, "src/app/api/og/home")));
  assert.ok(!fs.existsSync(path.join(root, "src/lib/og/home-og-card.tsx")));
});
