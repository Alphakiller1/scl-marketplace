import assert from "node:assert/strict";
import { test } from "node:test";

import { HERO_SLIDES } from "@/lib/hero-slides";

/**
 * Owner lock — includes the approved responsive design copy.
 * Visual fidelity work must not rewrite this approved launch language.
 */
test("hero CTA language remains owner-locked", () => {
  assert.deepEqual(
    HERO_SLIDES.map((s) => ({
      id: s.id,
      eyebrow: s.eyebrow,
      title: s.title,
      cta: s.cta,
      href: s.href,
      body: s.body,
    })),
    [
      {
        id: "founding",
        eyebrow: "Founding Roster Forming",
        title: "Apply as a founding capper",
        cta: "Track your record",
        href: "/signup",
        body: "Build a public, inspectable record from day one — every pick, timestamp, line, and result verified. Because transparency matters.",
      },
      {
        id: "discover",
        eyebrow: "Discover Cappers",
        title: "Compare verified cappers",
        cta: "Explore leaderboard",
        href: "/leaderboard",
        body: "Compare units, ROI and graded picks on the leaderboard.",
      },
      {
        id: "verify",
        eyebrow: "Track & Verify",
        title: "Sell, track, & verify your predictions",
        cta: "Track your record",
        href: "/signup",
        body: "Log verified plays, earn a public rank others can check, and keep payments on your own storefront. SCL does not process payments.",
      },
    ],
  );
});
