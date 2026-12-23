const PLATES: Record<string, string> = {
  ALL: "all",
  CROSS_SPORTS: "all",
  NBA: "basketball",
  WNBA: "basketball",
  NCAAB: "basketball",
  NFL: "football",
  NCAAF: "football",
  CFL: "football",
  UFL: "football",
  MLB: "baseball",
  NHL: "hockey",
  TENNIS: "tennis",
  PGA: "golf",
  MMA: "combat",
  BOXING: "combat",
  SOCCER: "soccer",
  NASCAR: "racing",
};

export function recapPhotoUrl(sport: string, visible: boolean) {
  return `/assets/scl/recaps/${visible && Object.hasOwn(PLATES, sport) ? PLATES[sport] : "neutral"}.webp`;
}

/**
 * Cover the canvas without ever distorting the artwork.
 *
 * The previous draw cut the plate in two and stretched each half onto a
 * destination rectangle of a different shape, so the equipment strip along
 * the bottom — the whole point of the photograph — was squashed by 48% on
 * portrait and 85% on square. Story happened to land within 4% of the source
 * ratio, which is the only reason it looked right.
 *
 * Every plate is 1080×1350. Scaling to the canvas width keeps the artwork at
 * its natural proportions on every format and anchors it to the bottom, so
 * the equipment never leaves the frame. A canvas taller than the plate gains
 * dark sky above it rather than a stretched one.
 */
export function drawRecapPhoto(
  ctx: CanvasRenderingContext2D,
  photo: HTMLImageElement | null,
  width: number,
  height: number,
) {
  ctx.fillStyle = "#040811";
  ctx.fillRect(0, 0, width, height);
  if (photo && photo.naturalWidth > 0 && photo.naturalHeight > 0) {
    const drawHeight = (photo.naturalHeight * width) / photo.naturalWidth;
    const top = height - drawHeight;
    ctx.drawImage(photo, 0, top, width, drawHeight);
    if (top > 0) {
      // Fade the plate's top edge into the ink above it, so the extra
      // headroom reads as more night sky rather than as a seam.
      const blend = ctx.createLinearGradient(0, top, 0, top + 190);
      blend.addColorStop(0, "#040811");
      blend.addColorStop(1, "#04081100");
      ctx.fillStyle = blend;
      ctx.fillRect(0, top, width, 190);
    }
  }
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, "#02040cb5");
  shade.addColorStop(0.16, "#02040c38");
  shade.addColorStop(0.39, "#02040c28");
  shade.addColorStop(0.72, "#02040c21");
  shade.addColorStop(0.84, "#02040c00");
  shade.addColorStop(1, "#02040cf0");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
}
