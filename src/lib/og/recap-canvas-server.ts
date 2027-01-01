import "server-only";

import { join } from "node:path";

import { createCanvas, GlobalFonts, loadImage, Path2D } from "@napi-rs/canvas";

import {
  FACE_FILES,
  recapFontAlias,
  SERVER_RECAP_FONTS,
  translateRecapFont,
} from "@/lib/og/recap-fonts";
import {
  renderAdminRecap,
  type AdminRecapRenderInput,
} from "@/lib/admin-recap-graphic";
import {
  RECAP_DIMENSIONS,
  renderRecap,
  type Face,
  type RecapCanvas,
  type RecapImage,
} from "@/lib/recap-graphic";
import {
  summarizeRecap,
  type RecapData,
  type RecapOptions,
} from "@/lib/recaps";
import type { RecapImageLoader } from "@/lib/recap-design";
import { siteUrl } from "@/lib/site-url";

/**
 * Draw the admin recap graphics on the server.
 *
 * A scheduled post has no browser, and the studio's graphic is imperative
 * Canvas2D — a thousand lines of it, under owner rules about plate shape,
 * watermark and footer. Re-expressing that in `ImageResponse`/satori would be
 * a second implementation free to drift from the one the owner approves on
 * screen. So the same drawing code runs here against a native canvas, and
 * what posts is what the studio showed.
 *
 * Two things the browser does for free have to be arranged by hand: the
 * weights (see `recap-fonts.ts`) and the avatar images.
 */

let fontsRegistered = false;
function registerFonts() {
  if (fontsRegistered) return;
  const dir = join(process.cwd(), "data/og/fonts");
  for (const face of Object.keys(FACE_FILES) as Face[]) {
    for (const [weight, file] of Object.entries(FACE_FILES[face])) {
      const ok = GlobalFonts.registerFromPath(
        join(dir, `${file}.ttf`),
        recapFontAlias(face, Number(weight)),
      );
      if (!ok) throw Error(`Recap font failed to register: ${file}.ttf`);
    }
  }
  fontsRegistered = true;
}

function patchFontSetter(context: object) {
  const proto = Object.getPrototypeOf(context) as object;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "font");
  if (!descriptor?.set || !descriptor.get) {
    throw Error("Server canvas exposes no font property to patch.");
  }
  const { get, set } = descriptor;
  Object.defineProperty(context, "font", {
    configurable: true,
    get() {
      return get.call(this) as string;
    },
    set(value: string) {
      set.call(this, translateRecapFont(value) ?? value);
    },
  });
}

/**
 * 2. Avatars. The drawing code asks for `/_next/image?url=…`, which only a
 *    browser can resolve, and a capper logo is a remote URL we should not let
 *    stall a scheduled run. Both are fetched here against the public origin
 *    with a short timeout; a failure returns no image and the renderer falls
 *    back to its initials tile, exactly as it does in the studio.
 */
async function serverLoadImage(source: string): Promise<RecapImage> {
  const url = source.startsWith("http") ? source : `${siteUrl()}${source}`;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!response.ok) throw Error(`Recap image unavailable (${response.status})`);
  const image = await loadImage(Buffer.from(await response.arrayBuffer()));
  return image as unknown as RecapImage;
}

export { SERVER_RECAP_FONTS, translateRecapFont };

export type ServerRecapResult = {
  png: Buffer;
  width: number;
  height: number;
  rowsDrawn: number;
};

/** Render one admin recap and hand back the PNG bytes. */
export async function renderAdminRecapServer(
  input: Omit<AdminRecapRenderInput, "fonts">,
  load: RecapImageLoader = serverLoadImage,
): Promise<ServerRecapResult> {
  registerFonts();
  const [width, height] = RECAP_DIMENSIONS[input.options.format];
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  patchFontSetter(context);

  const { rowsDrawn } = await renderAdminRecap(
    canvas as unknown as RecapCanvas,
    { ...input, fonts: SERVER_RECAP_FONTS },
    load,
    (svg) => new Path2D(svg) as unknown as globalThis.Path2D,
  );
  return { png: canvas.toBuffer("image/png"), width, height, rowsDrawn };
}

/** Same logo, artwork and verification rules as the capper studio. */
export async function renderRecapServer(
  data: RecapData,
  options: RecapOptions,
  sportLabel: string,
  load: RecapImageLoader = serverLoadImage,
) {
  registerFonts();
  const [width, height] = RECAP_DIMENSIONS[options.format];
  const canvas = createCanvas(width, height);
  patchFontSetter(canvas.getContext("2d"));
  const flags = await renderRecap(
    canvas as unknown as RecapCanvas,
    data,
    options,
    summarizeRecap(data, options),
    sportLabel,
    SERVER_RECAP_FONTS,
    load,
    (svg) => new Path2D(svg) as unknown as globalThis.Path2D,
  );
  return { png: canvas.toBuffer("image/png"), width, height, ...flags };
}
