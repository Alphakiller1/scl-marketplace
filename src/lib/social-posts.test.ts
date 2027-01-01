import assert from "node:assert/strict";
import test from "node:test";

import {
  captionHasLink,
  checkSocialImage,
  effectiveIncludesLink,
  formatPostCost,
  SOCIAL_IMAGE_MAX_BYTES,
  SOCIAL_POST_LINK,
  SOCIAL_POST_MAX_ATTEMPTS,
  socialPostHoldReason,
  socialPostIsDue,
  socialPostRemaining,
  socialPostText,
  validateSocialPost,
  X_POST_COST_PLAIN,
  X_POST_COST_WITH_LINK,
  xPostCost,
} from "@/lib/social-posts";

const NOW = new Date("2026-12-24T15:00:00Z");

// ---------------------------------------------------------------------------
// Cost — the reason the toggle exists
// ---------------------------------------------------------------------------

test("cost: a link costs more than thirteen times a plain post", () => {
  assert.equal(xPostCost(true), X_POST_COST_WITH_LINK);
  assert.equal(xPostCost(false), X_POST_COST_PLAIN);
  assert.ok(X_POST_COST_WITH_LINK / X_POST_COST_PLAIN > 13);
});

test("cost: the plain price keeps its third decimal", () => {
  // $0.02 would misstate it by a third; the owners budget against this label.
  assert.equal(formatPostCost(false), "$0.015");
  assert.equal(formatPostCost(true), "$0.20");
});

test("cost: a link typed into the caption is billed even with the toggle off", () => {
  const caption = "Big week. https://sportscappersleaderboard.com/leaderboard";
  assert.equal(effectiveIncludesLink(caption, false), true);
  assert.equal(formatPostCost(effectiveIncludesLink(caption, false)), "$0.20");
});

test("cost: a plain caption with the toggle off is the cheap rate", () => {
  assert.equal(effectiveIncludesLink("No link here", false), false);
});

// ---------------------------------------------------------------------------
// Post text
// ---------------------------------------------------------------------------

test("text: the link is appended only when asked for", () => {
  assert.equal(socialPostText("Hello", false), "Hello");
  assert.equal(socialPostText("Hello", true), `Hello\n\n${SOCIAL_POST_LINK}`);
});

test("text: a caption that already links is not given a second one", () => {
  const caption = "See https://sportscappersleaderboard.com/honors";
  assert.equal(socialPostText(caption, true), caption);
});

test("text: an image-only post with the link on is just the link", () => {
  assert.equal(socialPostText("   ", true), SOCIAL_POST_LINK);
});

test("text: surrounding whitespace is trimmed", () => {
  assert.equal(socialPostText("  Hello  ", false), "Hello");
});

test("captionHasLink: http and https both count", () => {
  assert.ok(captionHasLink("http://example.com"));
  assert.ok(captionHasLink("https://example.com"));
  assert.ok(!captionHasLink("sportscappersleaderboard.com"));
});

// ---------------------------------------------------------------------------
// Image checks — the camera-roll cases
// ---------------------------------------------------------------------------

test("image: a normal JPEG passes", () => {
  assert.deepEqual(
    checkSocialImage({ contentType: "image/jpeg", bytes: 900_000 }),
    { ok: true },
  );
});

test("image: a charset suffix does not break the type check", () => {
  assert.deepEqual(
    checkSocialImage({ contentType: "image/png; charset=binary", bytes: 10 }),
    { ok: true },
  );
});

test("image: HEIC is named, because every iPhone produces it", () => {
  const result = checkSocialImage({ contentType: "image/heic", bytes: 100 });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.error.includes("Most Compatible"));
});

test("image: over the limit is refused with its real size", () => {
  const result = checkSocialImage({
    contentType: "image/jpeg",
    bytes: SOCIAL_IMAGE_MAX_BYTES + 1,
  });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.ok(result.error.includes("4.0 MB"));
});

test("image: GIF is refused, because it cannot be posted", () => {
  assert.equal(
    checkSocialImage({ contentType: "image/gif", bytes: 100 }).ok,
    false,
  );
});

test("image: the limit stays under Vercel's 4.5 MB request cap", () => {
  assert.ok(SOCIAL_IMAGE_MAX_BYTES < 4.5 * 1024 * 1024);
});

test("image: exactly the limit is allowed", () => {
  assert.deepEqual(
    checkSocialImage({
      contentType: "image/png",
      bytes: SOCIAL_IMAGE_MAX_BYTES,
    }),
    { ok: true },
  );
});

test("image: an empty file is refused", () => {
  const result = checkSocialImage({ contentType: "image/png", bytes: 0 });
  assert.equal(result.ok, false);
});

test("image: a PDF is refused", () => {
  const result = checkSocialImage({
    contentType: "application/pdf",
    bytes: 10,
  });
  assert.equal(result.ok, false);
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function draft(over: Partial<Parameters<typeof validateSocialPost>[0]> = {}) {
  return {
    name: "Promo",
    caption: "Hello there",
    includeLink: false,
    imageUrl: null,
    scheduledAt: null,
    ...over,
  };
}

test("validate: a normal post is fine", () => {
  assert.deepEqual(validateSocialPost(draft(), NOW), { ok: true });
});

test("validate: a nameless post is refused", () => {
  const result = validateSocialPost(draft({ name: "   " }), NOW);
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.field, "name");
});

test("validate: an empty post is refused, but an image alone is enough", () => {
  const empty = validateSocialPost(draft({ caption: "" }), NOW);
  assert.equal(empty.ok, false);
  assert.deepEqual(
    validateSocialPost(
      draft({ caption: "", imageUrl: "https://example.com/a.png" }),
      NOW,
    ),
    { ok: true },
  );
});

test("validate: the limit counts the link that will be appended", () => {
  // 270 characters fits alone, but not once a 23-character link and two
  // newlines are added. This is the case that would otherwise fail at X.
  const caption = "a".repeat(270);
  assert.deepEqual(validateSocialPost(draft({ caption }), NOW), { ok: true });
  const withLink = validateSocialPost(
    draft({ caption, includeLink: true }),
    NOW,
  );
  assert.equal(withLink.ok, false);
  if (withLink.ok) return;
  assert.equal(withLink.field, "caption");
  assert.ok(withLink.error.includes("turn the link off"));
});

test("validate: a past time is refused, a minute's slack is not", () => {
  const past = validateSocialPost(
    draft({ scheduledAt: new Date(NOW.getTime() - 5 * 60_000) }),
    NOW,
  );
  assert.equal(past.ok, false);
  assert.deepEqual(
    validateSocialPost(
      draft({ scheduledAt: new Date(NOW.getTime() - 10_000) }),
      NOW,
    ),
    { ok: true },
  );
});

test("remaining: counts a URL as 23 the way X does", () => {
  const plain = socialPostRemaining("", false);
  assert.equal(plain, 280);
  // 23 for the link plus the two newlines joining it.
  assert.equal(socialPostRemaining("", true), 280 - 23);
});

// ---------------------------------------------------------------------------
// Due logic
// ---------------------------------------------------------------------------

function post(over: Partial<Parameters<typeof socialPostIsDue>[0]> = {}) {
  return {
    id: "p1",
    status: "PENDING",
    scheduledAt: null,
    attempts: 0,
    ...over,
  };
}

test("due: no scheduled time means post at the next run", () => {
  assert.equal(socialPostIsDue(post(), NOW), true);
});

test("due: a future time waits", () => {
  assert.equal(
    socialPostIsDue(
      post({ scheduledAt: new Date(NOW.getTime() + 60_000) }),
      NOW,
    ),
    false,
  );
});

test("due: a past time fires", () => {
  assert.equal(
    socialPostIsDue(
      post({ scheduledAt: new Date(NOW.getTime() - 60_000) }),
      NOW,
    ),
    true,
  );
});

test("due: only PENDING posts fire", () => {
  for (const status of ["POSTED", "CANCELED", "FAILED"]) {
    assert.equal(socialPostIsDue(post({ status }), NOW), false, status);
  }
});

test("due: a post stops after the attempt ceiling", () => {
  // Otherwise a depleted balance means a billed call every 15 minutes forever.
  assert.equal(
    socialPostIsDue(post({ attempts: SOCIAL_POST_MAX_ATTEMPTS }), NOW),
    false,
  );
  assert.equal(
    socialPostIsDue(post({ attempts: SOCIAL_POST_MAX_ATTEMPTS - 1 }), NOW),
    true,
  );
});

test("hold reason: says why an exhausted post is sitting there", () => {
  assert.equal(socialPostHoldReason(post()), null);
  const held = socialPostHoldReason(
    post({ attempts: SOCIAL_POST_MAX_ATTEMPTS }),
  );
  assert.ok(held?.includes("Stopped after"));
});
