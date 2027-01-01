import assert from "node:assert/strict";
import { test } from "node:test";

import { HERO_SLIDES } from "@/lib/hero-slides";

/**
 * Owner lock — includes the approved responsive design copy.
 * The owner retired the founding-capper slide on 2027-01-01, leaving two.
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
        title: "Track. Verify. Build Your Winning Reputation.",
        cta: "Track your record",
        href: "/signup",
        body: "Every pick deserves a public record. Log your plays, track your performance, and build a transparent, verifiable track record that your followers can independently inspect. Even sell your picks through your own SCL storefront!",
      },
    ],
  );
});
