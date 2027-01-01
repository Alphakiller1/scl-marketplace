import { SCL_PUBLIC_DOMAIN } from "@/lib/brand";
import { X_CAPTION_LIMIT, xCaptionLength } from "@/lib/admin-recaps";

/**
 * Ad-hoc social posts: the owners' own image and caption, posted once.
 *
 * Everything here is pure so the rules that decide what gets posted — and
 * what it costs — can be tested without a database or a provider.
 */

export const SOCIAL_POST_STATUSES = [
  "PENDING",
  "POSTED",
  "FAILED",
  "CANCELED",
] as const;
export type SocialPostStatus = (typeof SOCIAL_POST_STATUSES)[number];

/**
 * X's pay-per-use prices, in US dollars per post.
 *
 * The gap is the entire reason the link is a toggle: the same post costs
 * thirteen times more for carrying a URL. The owners budgeted against the
 * link price believing it was the only one.
 */
export const X_POST_COST_WITH_LINK = 0.2;
export const X_POST_COST_PLAIN = 0.015;

export function xPostCost(includeLink: boolean): number {
  return includeLink ? X_POST_COST_WITH_LINK : X_POST_COST_PLAIN;
}

/** `$0.20` / `$0.015`, for a label next to the toggle. */
export function formatPostCost(includeLink: boolean): string {
  const cost = xPostCost(includeLink);
  return `$${cost.toFixed(includeLink ? 2 : 3)}`;
}

/** The link an ad-hoc post appends when the toggle is on. */
export const SOCIAL_POST_LINK = `https://${SCL_PUBLIC_DOMAIN}`;

/**
 * The text that actually goes to X.
 *
 * The link is appended at post time rather than typed into the caption, so
 * the toggle and the price stay in step. A caption that already carries the
 * link is left alone: appending a second copy would cost the same $0.20 and
 * look careless.
 */
export function socialPostText(caption: string, includeLink: boolean): string {
  const trimmed = caption.trim();
  if (!includeLink) return trimmed;
  if (captionHasLink(trimmed)) return trimmed;
  return trimmed ? `${trimmed}\n\n${SOCIAL_POST_LINK}` : SOCIAL_POST_LINK;
}

const URL_PATTERN = /https?:\/\/\S+/i;

export function captionHasLink(caption: string): boolean {
  return URL_PATTERN.test(caption);
}

/**
 * What X will bill for this post, which is not always what the toggle says:
 * a URL typed into the caption costs $0.20 whether or not the toggle is on.
 * The composer shows this rather than the toggle's own price.
 */
export function effectiveIncludesLink(
  caption: string,
  includeLink: boolean,
): boolean {
  return includeLink || captionHasLink(caption);
}

/**
 * Image types a post can carry.
 *
 * No GIF: X takes it only through its chunked upload, which this client does
 * not implement, so accepting one here would fail later at post time.
 */
export const SOCIAL_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;
/**
 * X allows 5 MB, but Vercel refuses any request body over 4.5 MB before the
 * upload route runs. Staying at 4 MB leaves room for the multipart wrapper.
 * The composer shrinks anything larger, so an owner never meets this limit.
 */
export const SOCIAL_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

export type SocialImageCheck = { ok: true } | { ok: false; error: string };

/**
 * Reject an image here rather than at X.
 *
 * A camera-roll photo is the expected input, and two of its habits break a
 * post: iPhones hand over HEIC, which X does not accept, and a modern phone
 * photo routinely exceeds the limit. Both produce an opaque provider error if they
 * are allowed through, long after the owner has left the page.
 */
export function checkSocialImage(input: {
  contentType: string;
  bytes: number;
}): SocialImageCheck {
  const type = input.contentType.toLowerCase().split(";")[0].trim();
  if (!(SOCIAL_IMAGE_TYPES as readonly string[]).includes(type)) {
    const friendly =
      type === "image/heic" || type === "image/heif"
        ? "That iPhone HEIC photo could not be converted. In Settings → Camera → Formats choose “Most Compatible”, or share the photo once to convert it to JPEG."
        : `${type || "That file"} is not an image X accepts.`;
    return {
      ok: false,
      error: `${friendly} Use PNG, JPEG or WebP.`,
    };
  }
  if (input.bytes <= 0) {
    return { ok: false, error: "That file is empty." };
  }
  if (input.bytes > SOCIAL_IMAGE_MAX_BYTES) {
    const mb = (input.bytes / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      error: `That image is ${mb} MB. The limit is 4 MB — scale it down and try again.`,
    };
  }
  return { ok: true };
}

export type SocialPostDraft = {
  name: string;
  caption: string;
  includeLink: boolean;
  imageUrl: string | null;
  scheduledAt: Date | null;
};

export type SocialPostValidation =
  | { ok: true }
  | { ok: false; field: "name" | "caption" | "scheduledAt"; error: string };

export const SOCIAL_POST_NAME_MAX = 80;

/**
 * Validate a draft before it is saved.
 *
 * The caption is measured with `xCaptionLength`, which counts every URL as 23
 * characters the way X does — and against the text *including* the appended
 * link, because that is what gets posted. A caption that fits in the box but
 * not after the link would otherwise fail at post time.
 */
export function validateSocialPost(
  draft: SocialPostDraft,
  now = new Date(),
): SocialPostValidation {
  const name = draft.name.trim();
  if (!name) {
    return { ok: false, field: "name", error: "Give the post a name." };
  }
  if (name.length > SOCIAL_POST_NAME_MAX) {
    return {
      ok: false,
      field: "name",
      error: `Keep the name under ${SOCIAL_POST_NAME_MAX} characters.`,
    };
  }

  const caption = draft.caption.trim();
  if (!caption && !draft.imageUrl) {
    return {
      ok: false,
      field: "caption",
      error: "Add a caption, an image, or both — a post cannot be empty.",
    };
  }
  const length = xCaptionLength(socialPostText(caption, draft.includeLink));
  if (length > X_CAPTION_LIMIT) {
    const over = length - X_CAPTION_LIMIT;
    return {
      ok: false,
      field: "caption",
      error: draft.includeLink
        ? `${over} characters over X's ${X_CAPTION_LIMIT} limit, counting the link (X counts any link as 23). Shorten it or turn the link off.`
        : `${over} characters over X's ${X_CAPTION_LIMIT} limit.`,
    };
  }

  if (
    draft.scheduledAt &&
    draft.scheduledAt.getTime() < now.getTime() - 60_000
  ) {
    return {
      ok: false,
      field: "scheduledAt",
      error: "That time is in the past.",
    };
  }
  return { ok: true };
}

/** Characters left in the box, counting the link that will be appended. */
export function socialPostRemaining(
  caption: string,
  includeLink: boolean,
): number {
  return X_CAPTION_LIMIT - xCaptionLength(socialPostText(caption, includeLink));
}

/**
 * Give up after this many tries.
 *
 * The runner fires every 15 minutes. A post failing for a reason no retry
 * fixes — a depleted balance, a revoked token — would otherwise keep calling
 * a billed API around the clock. Three attempts is enough to ride out a
 * transient provider error without becoming a loop.
 */
export const SOCIAL_POST_MAX_ATTEMPTS = 3;

export type DueSocialPost = {
  id: string;
  status: string;
  scheduledAt: Date | null;
  attempts: number;
};

/**
 * Is this post due now?
 *
 * A null `scheduledAt` means "post at the next run", which is how publish-now
 * is expressed: the composer saves the row and the runner picks it up, so one
 * code path posts everything and there is no second implementation that could
 * behave differently.
 */
export function socialPostIsDue(
  post: DueSocialPost,
  now = new Date(),
): boolean {
  if (post.status !== "PENDING") return false;
  if (post.attempts >= SOCIAL_POST_MAX_ATTEMPTS) return false;
  if (!post.scheduledAt) return true;
  return post.scheduledAt.getTime() <= now.getTime();
}

/** Why a pending post is not going out, for the list. */
export function socialPostHoldReason(post: DueSocialPost): string | null {
  if (post.status !== "PENDING") return null;
  if (post.attempts >= SOCIAL_POST_MAX_ATTEMPTS) {
    return `Stopped after ${SOCIAL_POST_MAX_ATTEMPTS} failed attempts. Fix the cause, then duplicate the post to try again.`;
  }
  return null;
}
