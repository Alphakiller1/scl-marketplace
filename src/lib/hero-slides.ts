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
    title: "Sell, track, & verify your predictions",
    body: "Log verified plays, earn a public rank others can check, and keep payments on your own storefront. SCL does not process payments.",
    href: "/signup",
    cta: "Track your record",
  },
];
