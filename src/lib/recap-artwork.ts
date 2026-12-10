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

/** Keep natural equipment proportions near the footer and reflow the arena above it. */
export function drawRecapPhoto(
  ctx: CanvasRenderingContext2D,
  photo: HTMLImageElement | null,
  width: number,
  height: number,
) {
  ctx.fillStyle = "#040811";
  ctx.fillRect(0, 0, width, height);
  if (photo) {
    const sourceSplit = Math.round(photo.naturalHeight * 0.57);
    const foregroundHeight = height * 0.29;
    const split = Math.round(height - foregroundHeight);
    ctx.drawImage(
      photo,
      0,
      0,
      photo.naturalWidth,
      sourceSplit,
      0,
      0,
      width,
      split,
    );
    ctx.drawImage(
      photo,
      0,
      sourceSplit,
      photo.naturalWidth,
      photo.naturalHeight - sourceSplit,
      0,
      split,
      width,
      height - split,
    );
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
