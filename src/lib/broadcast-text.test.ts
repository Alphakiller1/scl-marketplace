import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { renderBroadcastHtml, renderBroadcastText } from "@/lib/email";
import { buildEmailImageId, formatEmailImageToken } from "@/lib/email-image";
import { SCL_POSTAL_ADDRESS_LINES } from "@/lib/email-postal-address";

const ADDRESS_TEXT = SCL_POSTAL_ADDRESS_LINES.join("\n");
const UNSUBSCRIBE = "https://scl.test/unsubscribe?token=abc.def";

describe("the plain-text twin of a campaign", () => {
  it("carries the paragraphs, the opt-out and the address, in that order", () => {
    const text = renderBroadcastText({
      body: "First paragraph.\n\nSecond paragraph.",
      unsubscribeUrl: UNSUBSCRIBE,
    });
    assert.ok(text.startsWith("First paragraph.\n\nSecond paragraph."));
    assert.ok(text.includes(`Unsubscribe from announcements: ${UNSUBSCRIBE}`));
    assert.ok(text.trimEnd().endsWith(ADDRESS_TEXT));
    assert.ok(
      text.indexOf(UNSUBSCRIBE) < text.indexOf(SCL_POSTAL_ADDRESS_LINES[0]),
    );
  });

  it("offers no opt-out on a direct message, matching the HTML part", () => {
    const body = "A note just for you.";
    const text = renderBroadcastText({ body });
    assert.ok(!text.includes("Unsubscribe"));
    assert.ok(
      !renderBroadcastHtml({ body, imageUrl: () => null }).includes(
        "Unsubscribe",
      ),
    );
    assert.ok(text.trimEnd().endsWith(ADDRESS_TEXT));
  });

  it("describes a picture where the HTML shows one, and drops what the HTML drops", () => {
    const id = buildEmailImageId("a".repeat(16), 1120);
    const body = `Look at this.\n\n${formatEmailImageToken(id, "Week 1 slate")}\n\nThoughts?`;
    const text = renderBroadcastText({ body });
    assert.ok(text.includes("[Image: Week 1 slate]"));
    assert.ok(text.includes("Look at this."));
    assert.ok(text.includes("Thoughts?"));
    // No raw token reaches the reader in either part.
    assert.ok(!text.includes("[image:"));

    // A token the HTML renderer cannot resolve is absent from both parts.
    const stale = "Before.\n\n[image:not-a-handle|Stale]\n\nAfter.";
    assert.ok(!renderBroadcastText({ body: stale }).includes("Stale"));
    assert.ok(
      !renderBroadcastHtml({ body: stale, imageUrl: () => null }).includes(
        "Stale",
      ),
    );
  });
});
