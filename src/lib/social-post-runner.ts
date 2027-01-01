import "server-only";

import { prisma } from "@/lib/prisma";
import {
  getPendingSocialPosts,
  type SocialPostRecord,
} from "@/lib/queries/social-posts";
import { recapPublishProvider } from "@/lib/recap-publisher";
import {
  SOCIAL_POST_MAX_ATTEMPTS,
  socialPostIsDue,
  socialPostText,
} from "@/lib/social-posts";
import { postToX, xConfigured } from "@/lib/x-client";

export type SocialPostRunOutcome = {
  id: string;
  name: string;
  status: "posted" | "failed" | "skipped";
  detail: string;
};

export type SocialPostRunResult = {
  ok: boolean;
  provider: string;
  considered: number;
  due: number;
  outcomes: SocialPostRunOutcome[];
};

/**
 * Fetch an uploaded image back for posting.
 *
 * The bytes are not kept in the row: a 5 MB image in a text column would be
 * read by every list query. The object is public in Supabase storage, which
 * is also what makes the composer able to preview it.
 */
async function fetchImage(
  url: string,
): Promise<{ buffer: Buffer; contentType: string } | { error: string }> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) {
      return { error: `Image could not be fetched (HTTP ${response.status}).` };
    }
    const contentType = (response.headers.get("content-type") ?? "image/jpeg")
      .split(";")[0]
      .trim();
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength === 0) {
      return { error: "The stored image is empty." };
    }
    return { buffer, contentType };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "fetch failed";
    return { error: `Image could not be fetched: ${reason}` };
  }
}

/**
 * Post one ad-hoc post.
 *
 * A row is stamped POSTED only when X returned an id. Every other path leaves
 * it PENDING with the reason recorded and the attempt counted, so the next
 * run retries — until `SOCIAL_POST_MAX_ATTEMPTS`, after which it is FAILED and
 * stops calling a billed API on a schedule.
 */
async function runOne(post: SocialPostRecord): Promise<SocialPostRunOutcome> {
  // Count the attempt before calling X, and only if nobody else has. Two
  // overlapping runs would otherwise both post the same row.
  const claim = await prisma.socialPost.updateMany({
    where: { id: post.id, status: "PENDING", attempts: post.attempts },
    data: { attempts: { increment: 1 } },
  });
  if (claim.count === 0) {
    return {
      id: post.id,
      name: post.name,
      status: "skipped",
      detail: "Changed or already handled by another run.",
    };
  }

  let image: { buffer: Buffer; contentType: string } | undefined;
  if (post.imageUrl) {
    const fetched = await fetchImage(post.imageUrl);
    if ("error" in fetched) {
      return fail(post, fetched.error);
    }
    image = fetched;
  }

  const result = await postToX({
    text: socialPostText(post.caption, post.includeLink),
    ...(image ? { image } : {}),
  });

  if (!result.ok) {
    return fail(
      post,
      result.needsReauthorize
        ? `${result.error} The X connection must be re-authorized before posts can go out.`
        : result.error,
    );
  }

  await prisma.socialPost.update({
    where: { id: post.id },
    data: {
      status: "POSTED",
      postedAt: new Date(),
      postId: result.postId,
      postUrl: result.url,
      lastError: null,
    },
  });
  return {
    id: post.id,
    name: post.name,
    status: "posted",
    detail: result.url,
  };
}

async function fail(
  post: SocialPostRecord,
  reason: string,
): Promise<SocialPostRunOutcome> {
  const attempts = post.attempts + 1;
  const exhausted = attempts >= SOCIAL_POST_MAX_ATTEMPTS;
  await prisma.socialPost
    .update({
      where: { id: post.id },
      data: {
        status: exhausted ? "FAILED" : "PENDING",
        lastError: reason.slice(0, 500),
      },
    })
    .catch(() => undefined);
  return {
    id: post.id,
    name: post.name,
    status: "failed",
    detail: exhausted
      ? `${reason} Stopped after ${SOCIAL_POST_MAX_ATTEMPTS} attempts.`
      : reason,
  };
}

/**
 * Send every ad-hoc post whose time has come.
 *
 * With no provider wired nothing is attempted and nothing is stamped: the
 * posts stay pending so they go out once the connection exists, rather than
 * being consumed by a run that could not post them.
 */
export async function runSocialPosts(
  now = new Date(),
): Promise<SocialPostRunResult> {
  const provider = recapPublishProvider();
  let pending: SocialPostRecord[];
  try {
    pending = await getPendingSocialPosts(now);
  } catch (error) {
    console.error("[social-posts] pending read failed", error);
    return { ok: false, provider, considered: 0, due: 0, outcomes: [] };
  }

  const due = pending.filter((post) => socialPostIsDue(post, now));
  if (due.length === 0) {
    return {
      ok: true,
      provider,
      considered: pending.length,
      due: 0,
      outcomes: [],
    };
  }

  if (provider !== "x" || !xConfigured()) {
    return {
      ok: true,
      provider,
      considered: pending.length,
      due: due.length,
      outcomes: due.map((post) => ({
        id: post.id,
        name: post.name,
        status: "skipped" as const,
        detail:
          "X is not connected, so nothing was posted. The post stays pending.",
      })),
    };
  }

  const outcomes: SocialPostRunOutcome[] = [];
  for (const post of due) {
    outcomes.push(await runOne(post));
  }
  return {
    ok: true,
    provider,
    considered: pending.length,
    due: due.length,
    outcomes,
  };
}
