import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { checkSocialImage, SOCIAL_IMAGE_MAX_BYTES } from "@/lib/social-posts";
import {
  ensureStorageBucket,
  getSocialMediaStorage,
  storagePublicUrl,
  uploadStorageObject,
} from "@/lib/supabase-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Upload one photo for an ad-hoc social post.
 *
 * A route rather than a server action because server actions cap request
 * bodies well below the 5 MB X allows, and a camera-roll photo routinely runs
 * to several megabytes. Rejecting a valid photo on a framework limit would
 * look like a broken feature.
 *
 * Gated by hand rather than with `requireAdmin`, which redirects: a fetch from
 * the composer needs a JSON 401, not an HTML login page.
 */
export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true },
  });
  if (user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Admins only." }, { status: 403 });
  }

  const storage = getSocialMediaStorage();
  if (!storage) {
    return NextResponse.json(
      {
        error:
          "Image storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
      },
      { status: 503 },
    );
  }

  let file: File | null = null;
  try {
    const form = await request.formData();
    const value = form.get("file");
    if (value instanceof File) file = value;
  } catch {
    return NextResponse.json(
      { error: "That upload could not be read." },
      { status: 400 },
    );
  }
  if (!file) {
    return NextResponse.json({ error: "Choose an image." }, { status: 400 });
  }

  // Check the declared size before reading the body into memory: a 50 MB
  // video picked by mistake should cost nothing to refuse.
  if (file.size > SOCIAL_IMAGE_MAX_BYTES) {
    const check = checkSocialImage({
      contentType: file.type,
      bytes: file.size,
    });
    return NextResponse.json(
      { error: check.ok ? "That image is too large." : check.error },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const check = checkSocialImage({
    contentType: file.type,
    bytes: buffer.byteLength,
  });
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  await ensureStorageBucket(storage).catch(() => undefined);

  const extension = file.type.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg";
  const path = `adhoc/${randomUUID()}.${extension}`;
  const uploaded = await uploadStorageObject(storage, path, buffer, file.type);
  if (!uploaded.ok) {
    return NextResponse.json({ error: uploaded.error }, { status: 502 });
  }

  return NextResponse.json({
    url: storagePublicUrl(storage, path),
    path,
    contentType: file.type,
    bytes: buffer.byteLength,
  });
}
