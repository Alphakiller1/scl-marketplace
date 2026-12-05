/**
 * The share card for the site itself — what a link to the bare domain unfurls
 * into in iMessage, WhatsApp, Discord, Slack and X.
 *
 * The home page used to point its OG image at `/api/og/capper/demo_capper`: a
 * SEED handle, chosen so the unfurl would not cost a leaderboard scan.
 * `ensure-owner-admin` disables `@scl.local` accounts in production, so the
 * capper route found nothing and rendered its "Capper not found" fallback. The
 * one link the owner hands out most read as a broken page.
 *
 * Drawn from the owner's reference art: neon trophy on a violet field, the
 * promise underneath. Vector rather than the supplied raster, which is 836x470
 * — upscaling it to the 1200x630 a share card is read at would soften the
 * tagline exactly where a preview renders largest.
 *
 * It takes no data, so it cannot 404, cannot go stale and costs no query.
 *
 * satori renders SVG GEOMETRY, not CSS or SVG filters, so the neon glow is
 * four passes of the same paths — wide and faint, mid, bright core, then a
 * hairline. satori also resolves function components in HTML but NOT inside an
 * `<svg>`, where a nested component renders nothing at all, silently; `.map`
 * over elements is fine. Every layout node needs `display: flex`: satori has
 * no block layout.
 */

const PINK = "#D6009F";
const PINK_CORE = "#FFF3FC";
const BLUE = "#2BB8FF";
const BLUE_CORE = "#F1F9FF";

const TAGLINE = "Follow the Leaderboard, Win More Bets";

const CUP = "M60 22 H140 V72 C140 102 122 124 100 124 C78 124 60 102 60 72 Z";
const HANDLE_LEFT = "M60 34 C26 34 22 74 54 90";
const HANDLE_RIGHT = "M140 34 C174 34 178 74 146 90";
const STEM = "M92 124 V152 M108 124 V152 M82 152 H118";
const BASE = "M58 158 H142 L152 182 H48 Z";
const PLINTH = "M44 190 H156";
const CROWN =
  "M70 22 L62 -2 L84 10 L100 -12 L116 10 L138 -2 L130 22 Z M70 30 H130";

/** Pink in the owner's art. */
const CUP_PATHS = [CROWN, CUP, HANDLE_LEFT, HANDLE_RIGHT, STEM];
/** Blue in the owner's art. */
const BASE_PATHS = [BASE, PLINTH];

/** Wide-and-faint through to the bright hairline core. */
const GLOW_PASSES = [
  { width: 22, opacity: 0.1, core: false },
  { width: 11, opacity: 0.22, core: false },
  { width: 5, opacity: 0.62, core: false },
  { width: 2, opacity: 0.95, core: true },
] as const;

function NeonPaths({
  paths,
  color,
  core,
}: {
  paths: readonly string[];
  color: string;
  core: string;
}) {
  return GLOW_PASSES.map((pass) => (
    <g
      key={`${color}-${pass.width}`}
      stroke={pass.core ? core : color}
      strokeWidth={pass.width}
      strokeOpacity={pass.opacity}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </g>
  ));
}

function NeonTrophy({ size }: { size: number }) {
  return (
    <svg viewBox="-6 -20 212 222" width={size} height={size} fill="none">
      {NeonPaths({ paths: CUP_PATHS, color: PINK, core: PINK_CORE })}
      {NeonPaths({ paths: BASE_PATHS, color: BLUE, core: BLUE_CORE })}
    </svg>
  );
}

export const HOME_OG_SIZE = { width: 1200, height: 630 } as const;

export function HomeOgCard() {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        backgroundColor: "#2B0B57",
        backgroundImage:
          "radial-gradient(circle at 50% 40%, #7A1FB8 0%, #4A1190 44%, #2A0A55 80%, #1B063A 100%)",
        fontFamily: "Barlow Condensed",
        color: "#FFFFFF",
      }}
    >
      {/*
        Bloom behind the trophy. The stacked-stroke glow scales with the
        artwork, so at share-card size it reads as a flat outline on its own;
        this halo is what makes it look lit.
      */}
      <div
        style={{
          position: "absolute",
          top: 60,
          left: 370,
          width: 460,
          height: 420,
          display: "flex",
          backgroundImage:
            "radial-gradient(circle at 50% 50%, rgba(214,0,159,0.38) 0%, rgba(214,0,159,0.14) 42%, rgba(214,0,159,0) 70%)",
        }}
      />

      <div style={{ display: "flex", marginTop: -26 }}>
        <NeonTrophy size={392} />
      </div>

      {/*
        No brand name and no domain on the card. Every unfurl already prints
        the title and the host beneath the image, so putting them here only
        repeats what the client draws.
      */}
      <div
        style={{
          display: "flex",
          marginTop: 10,
          paddingLeft: 56,
          paddingRight: 56,
        }}
      >
        <span
          style={{
            fontSize: 60,
            fontStyle: "italic",
            textAlign: "center",
            lineHeight: 1.1,
            color: "#FFFFFF",
          }}
        >
          {TAGLINE}
        </span>
      </div>
    </div>
  );
}
