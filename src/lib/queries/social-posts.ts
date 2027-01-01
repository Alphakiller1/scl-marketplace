import "server-only";

import { prisma } from "@/lib/prisma";
import type { SocialPostStatus } from "@/lib/social-posts";

export type SocialPostRecord = {
  id: string;
  name: string;
  caption: string;
  includeLink: boolean;
  imageUrl: string | null;
  imagePath: string | null;
  imageType: string | null;
  scheduledAt: Date | null;
  status: SocialPostStatus;
  postedAt: Date | null;
  postId: string | null;
  postUrl: string | null;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
};

type StoredSocialPost = Omit<SocialPostRecord, "status"> & { status: string };

/**
 * A stored status this build does not know is shown as FAILED rather than
 * trusted: the list must never imply a post went out when it cannot say so.
 */
function toStatus(value: string): SocialPostStatus {
  return value === "POSTED" ||
    value === "PENDING" ||
    value === "CANCELED" ||
    value === "FAILED"
    ? value
    : "FAILED";
}

export function toSocialPostRecord(row: StoredSocialPost): SocialPostRecord {
  return { ...row, status: toStatus(row.status) };
}

/**
 * Every ad-hoc post, newest first.
 *
 * Soft-fails to an empty list for the same reason the schedule list does:
 * before the migration lands, the rest of the Recaps tab must still work.
 */
export async function getSocialPosts(): Promise<{
  posts: SocialPostRecord[];
  failed: boolean;
}> {
  try {
    const rows = await prisma.socialPost.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return { posts: rows.map(toSocialPostRecord), failed: false };
  } catch (error) {
    console.error("[social-posts] list failed", error);
    return { posts: [], failed: true };
  }
}

/**
 * Pending posts the runner should consider.
 *
 * Filtered in the database on the indexed columns rather than by reading the
 * table and filtering in memory: this database already carries the site's row
 * volume and the runner fires every 15 minutes.
 */
export async function getPendingSocialPosts(
  now = new Date(),
): Promise<SocialPostRecord[]> {
  const rows = await prisma.socialPost.findMany({
    where: {
      status: "PENDING",
      OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }],
    },
    orderBy: { createdAt: "asc" },
    take: 25,
  });
  return rows.map(toSocialPostRecord);
}
