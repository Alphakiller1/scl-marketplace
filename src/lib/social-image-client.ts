"use client";

import { normalizeProfileMediaFile } from "@/lib/profile-media-client";
import { SOCIAL_IMAGE_MAX_BYTES, SOCIAL_IMAGE_TYPES } from "@/lib/social-posts";

/** Longest side to try, in order, until the JPEG fits. */
const LONG_SIDES = [4096, 3072, 2048, 1440];

/**
 * Make a camera-roll photo postable before it is uploaded.
 *
 * Converts HEIC, and re-encodes anything too large for the upload route. It
 * has to happen in the browser: Vercel refuses an oversized request body
 * before the route can shrink it. A file that is already fine is returned
 * untouched, so a finished graphic is never recompressed.
 */
export async function prepareSocialImage(file: File): Promise<File> {
  const normalized = await normalizeProfileMediaFile(file);
  const accepted = (SOCIAL_IMAGE_TYPES as readonly string[]).includes(
    normalized.type,
  );
  if (!accepted || normalized.size <= SOCIAL_IMAGE_MAX_BYTES) return normalized;

  const bitmap = await createImageBitmap(normalized);
  try {
    for (const longSide of LONG_SIDES) {
      const scale = Math.min(
        1,
        longSide / Math.max(bitmap.width, bitmap.height),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) break;
      // JPEG has no transparency; unpainted pixels would come out black.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      if (blob && blob.size <= SOCIAL_IMAGE_MAX_BYTES) {
        const name = normalized.name.replace(/\.[^.]+$/, "") || "photo";
        return new File([blob], `${name}.jpg`, { type: "image/jpeg" });
      }
    }
  } finally {
    bitmap.close();
  }
  return normalized;
}
