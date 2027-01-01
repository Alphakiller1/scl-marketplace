"use server";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import {
  socialPostInputSchema,
  type SocialPostInput,
} from "@/lib/schemas/social-post.schema";
import { requireAdmin } from "@/lib/session";
import {
  getSocialMediaStorage,
  storagePublicUrl,
} from "@/lib/supabase-storage";

type Result = { ok: true } | { ok: false; error: string };

const STORAGE_ERROR =
  "Ad-hoc post storage is unavailable. Apply the database migration first.";

/**
 * Save an ad-hoc post, new or edited.
 *
 * A post with no scheduled time goes out on the next cron run, which is how
 * "publish now" is expressed. There is deliberately no separate publish path:
 * one runner posts everything, so there is a single place where a billing or
 * scope failure is handled and recorded.
 */
export async function saveSocialPostAction(
  input: SocialPostInput,
): Promise<Result> {
  const admin = await requireAdmin();
  const parsed = socialPostInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check the post.",
    };
  }
  const value = parsed.data;

  // The runner fetches this URL from the server, so it may only ever name a
  // file the upload route put in our own bucket.
  if (value.imageUrl) {
    const storage = getSocialMediaStorage();
    if (!storage || !value.imageUrl.startsWith(storagePublicUrl(storage, ""))) {
      return { ok: false, error: "Upload the image again, then save." };
    }
  }

  const data = {
    name: value.name,
    caption: value.caption.trim(),
    includeLink: value.includeLink,
    imageUrl: value.imageUrl || null,
    imagePath: value.imagePath || null,
    imageType: value.imageType || null,
    scheduledAt: value.scheduledAt ? new Date(value.scheduledAt) : null,
  };

  try {
    if (value.id) {
      // Editing re-arms the post: a corrected caption should be tried again
      // rather than stay stuck behind the attempts that failed on the old one.
      // Only a post that has not gone out: the runner may have published it
      // while the editor was open, and re-arming it would post it twice.
      const saved = await prisma.socialPost.updateMany({
        where: { id: value.id, status: { in: ["PENDING", "FAILED"] } },
        data: { ...data, status: "PENDING", attempts: 0, lastError: null },
      });
      if (saved.count === 0) {
        revalidatePath("/admin/recaps");
        return {
          ok: false,
          error:
            "That post already went out or was canceled. Create a new post instead.",
        };
      }
    } else {
      await prisma.socialPost.create({
        data: { ...data, createdById: admin.id },
      });
    }
    revalidatePath("/admin/recaps");
    return { ok: true };
  } catch (error) {
    console.error("[social-posts] save failed", error);
    return { ok: false, error: STORAGE_ERROR };
  }
}

/** Stop a pending post going out, keeping the record of it. */
export async function cancelSocialPostAction(id: string): Promise<Result> {
  await requireAdmin();
  if (!id) return { ok: false, error: "Unknown post." };
  try {
    const canceled = await prisma.socialPost.updateMany({
      where: { id, status: { in: ["PENDING", "FAILED"] } },
      data: { status: "CANCELED" },
    });
    revalidatePath("/admin/recaps");
    if (canceled.count === 0) {
      // Canceling something already on X would make the list lie about what
      // the account published. Deleting from X is a separate decision.
      return {
        ok: false,
        error:
          "That post already went out. Delete it on X if you need it gone.",
      };
    }
    return { ok: true };
  } catch (error) {
    console.error("[social-posts] cancel failed", error);
    return { ok: false, error: STORAGE_ERROR };
  }
}

/** Remove the row. The image is left in storage; a live post still shows it. */
export async function deleteSocialPostAction(id: string): Promise<Result> {
  await requireAdmin();
  if (!id) return { ok: false, error: "Unknown post." };
  try {
    await prisma.socialPost.delete({ where: { id } });
    revalidatePath("/admin/recaps");
    return { ok: true };
  } catch (error) {
    console.error("[social-posts] delete failed", error);
    return { ok: false, error: STORAGE_ERROR };
  }
}
