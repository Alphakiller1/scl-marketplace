/** Owner-approved homepage positioning from the launch feedback document. */
export type HeroSlide = {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  href: string;
  cta: string;
};

export const HERO_SLIDES: HeroSlide[] = [
  {
    id: "founding",
    eyebrow: "Founding Roster Forming",
    title: "Apply as a founding capper",
    body: "Build a public, inspectable record from day one — every pick, timestamp, line, and result verified. Because transparency matters.",
    href: "/signup",
    cta: "Track your record",
  },
  {
    id: "discover",
    eyebrow: "Discover Cappers",
    title: "Compare verified cappers",
    body: "Compare units, ROI and graded picks on the leaderboard.",
    href: "/leaderboard",
    cta: "Explore leaderboard",
  },
  {
    id: "verify",
    eyebrow: "Track & Verify",
    title: "Track. Verify. Build Your Winning Reputation.",
    body: "Every pick deserves a public record. Log your plays, track your performance, and build a transparent, verifiable track record that your followers can independently inspect. Even sell your picks through your own SCL storefront!",
    href: "/signup",
    cta: "Track your record",
  },
];
