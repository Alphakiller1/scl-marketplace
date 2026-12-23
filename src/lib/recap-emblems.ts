import { OG } from "@/lib/og/tokens";
import type { RecapDesign } from "@/lib/recap-design";
const {
  mutedData: mist,
  blue,
  pink,
  ink900: ink,
  text: white,
  pinkText: rose,
  push: steel,
  line,
} = OG;
/**
 * What a place looks like.
 *
 * The podium's three cards ship as one carousel, and with the medal colours
 * gone (gold is off-brand) 1st, 2nd and 3rd were pixel-identical but for a
 * three-letter label: at feed-thumbnail size nothing told them apart. Each
 * place now wears the board's own rank vocabulary - the pink->blue brand
 * ramp, then blue, then steel - on the cup, its crown jewels and its glow.
 * First place is the brand ramp unchanged, so the hero cup on every other
 * card is untouched.
 */
const PLACES = [
  { from: pink, to: blue, glow: pink, alpha: 0.72 },
  { from: blue, to: mist, glow: blue, alpha: 0.62 },
  { from: mist, to: steel, glow: steel, alpha: 0.5 },
] as const;
/** Path2D belongs to the drawing backend. Never bundle a native module into the studio. */
export function recapEmblems(
  { x, txt, rule }: RecapDesign,
  createPath: (svg: string) => Path2D,
) {
  function path(d: string, col: string | CanvasGradient, b = 1, fill = false) {
    x.lineCap = "round";
    x.lineJoin = "round";
    if (fill) {
      x.fillStyle = col;
      x.fill(createPath(d));
    } else {
      x.lineWidth = b;
      x.strokeStyle = col;
      x.stroke(createPath(d));
    }
  }
  function circle(a: number, b: number, r: number, col: string, n = 0) {
    x.beginPath();
    x.arc(a, b, r, 0, Math.PI * 2);
    if (n) {
      x.lineWidth = n;
      x.strokeStyle = col;
      x.stroke();
    } else {
      x.fillStyle = col;
      x.fill();
    }
  }
  const star = (a: number, b: number, k: number, col: string) => {
    x.save();
    x.translate(a, b);
    x.scale(k, k);
    path(
      "M 0 -10 L 2.7 -3.1 L 10 -3.1 L 4.3 1.5 L 6 9 L 0 4.9 L -6 9 L -4.3 1.5 L -10 -3.1 L -2.7 -3.1 Z",
      col,
      0,
      true,
    );
    x.restore();
  };
  function cup(cx: number, cy: number, diam: number, rank = 0) {
    x.save();
    x.translate(cx, cy);
    x.scale(diam / 400, diam / 400);
    const place = PLACES[Math.max(rank - 1, 0)];
    const grad = x.createLinearGradient(-150, 0, 150, 0);
    grad.addColorStop(0, place.from);
    grad.addColorStop(1, place.to);
    for (let i = 0; i < 3; i++)
      circle(0, 0, 170 + i * 18, [OG.ink700, line + "a0", line + "60"][i], 1.4);
    for (let i = 0; i < 80; i++) {
      const a = (Math.PI * i) / 40,
        r = i % 5 === 0 ? 217 : 212;
      rule(
        208 * Math.cos(a),
        208 * Math.sin(a),
        r * Math.cos(a),
        r * Math.sin(a),
        i % 5 === 0 ? mist + "80" : mist + "45",
        1.5,
      );
    }
    const crown =
      "M-79 -115 L-99 -166 Q-44 -121 -39 -177 Q-18 -132 0 -194 Q18 -132 39 -177 Q44 -121 99 -166 L79 -115 Q0 -126 -79 -115 Z";
    const bowl =
      "M-95 -97 Q0 -111 95 -97 C94 -14 67 36 18 61 Q10 105 54 129 H-54 Q-10 105 -18 61 C-67 36 -94 -14 -95 -97 Z";
    const handles =
      "M-94 -78 H-159 Q-144 -2 -64 13 M94 -78 H159 Q144 -2 64 13 M-94 -56 H-128 Q-113 -22 -80 -15 M94 -56 H128 Q113 -22 80 -15";
    const plinth = "M-68 145 H68 L82 167 H-82 Z M-100 181 H100";
    path(bowl, ink, 0, true);
    path(crown, ink, 0, true);
    for (const d of [handles, bowl, plinth, crown]) {
      x.save();
      x.shadowBlur = diam * 0.047;
      x.shadowColor = place.glow;
      x.globalAlpha = place.alpha;
      path(d, grad, 12);
      x.restore();
      path(d, grad, 8);
      path(d, OG.blueInk, 2.2);
    }
    for (const [l, y] of [
      [-99, -166],
      [-39, -177],
      [0, -194],
      [39, -177],
      [99, -166],
    ]) {
      circle(l, y, 7, l < 0 ? place.from : place.to);
      circle(l, y, 3, white);
    }
    if (rank) {
      const label = ["1ST", "2ND", "3RD"][rank - 1];
      txt(label, 0, -33, 78, white, "display", 700, "center", 133, 1);
      for (const sign of [-1, 1]) {
        x.save();
        x.scale(sign, 1);
        path("M145 163 Q267 68 240 -53", mist, 2);
        for (let n = 0; n < 10; n++) {
          const a = 0.92 - 0.126 * n;
          x.save();
          x.translate(260 * Math.cos(a) - 14, 199 * Math.sin(a) + 3);
          x.rotate(a * 0.92 - 0.06);
          path("M0 0 Q-24 -7 -23 -32 Q-5 -24 0 0", mist, 0, true);
          path("M2 0 Q25 -2 34 -31 Q13 -25 2 0", white, 0, true);
          x.restore();
        }
        x.restore();
      }
    } else star(0, -32, 4.4, white);
    x.restore();
  }
  function icon(label: string, a: number, b: number, d: number) {
    x.save();
    x.translate(a, b);
    x.scale(d / 64, d / 64);
    const col = mist;
    const football = () => {
      x.save();
      x.rotate(-0.75);
      path(
        "M-31 0 Q0 -37 31 0 Q0 37 -31 0 Z M-19 -10 V10 M19 -10 V10 M-12 0 H12 M-7 -5 V5 M0 -5 V5 M7 -5 V5",
        col,
        3,
      );
      x.restore();
    };
    const basketball = () => {
      x.save();
      x.rotate(0.45);
      circle(0, 0, 26, col, 3);
      path(
        "M0 -26 V26 M-26 0 H26 M-18 -18 Q-3 0 -18 18 M18 -18 Q3 0 18 18",
        col,
        3,
      );
      x.restore();
    };
    /**
     * The college game gets a crest around its ball. NCAA Football drew the
     * identical glyph as the NFL, and NCAA Basketball the identical one as
     * the NBA, so two rows of an honors card could only be told apart by
     * reading their labels.
     */
    const crest = (ball: () => void) => {
      path("M-30 -30 H30 V3 Q30 25 0 34 Q-30 25 -30 3 Z", col, 3);
      x.save();
      x.translate(0, -3);
      x.scale(0.56, 0.56);
      ball();
      x.restore();
    };
    const college = /NCAA|college/i.test(label);
    if (label === "NHL") {
      path("M-26 -8 V10 C-26 28 26 28 26 10 V-8", col, 3);
      x.beginPath();
      x.ellipse(0, -8, 26, 12, 0, 0, Math.PI * 2);
      x.strokeStyle = col;
      x.lineWidth = 3;
      x.stroke();
      for (let i = -16; i <= 16; i += 8) rule(i, 11, i - 3, 16, col, 2);
    } else if (/Football|NFL|NCAAF|CFB|CFL|UFL/i.test(label)) {
      if (college) crest(football);
      else football();
    } else if (label === "All Sports") {
      path(
        "M-17 -21 H17 Q17 6 0 10 Q-17 6 -17 -21 Z M-17 -16 H-28 Q-27 0 -12 1 M17 -16 H28 Q27 0 12 1 M0 10 V23 M-12 23 H12",
        rose,
        3.5,
      );
      star(0, -8, 0.65, rose);
    } else if (/basketball|NBA|NCAAB|CBB/i.test(label)) {
      if (college) crest(basketball);
      else basketball();
    } else {
      circle(0, 0, 26, col, 3);
      star(0, 0, 1.45, col);
    }
    x.restore();
  }
  return { cup, icon };
}
