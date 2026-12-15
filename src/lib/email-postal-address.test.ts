import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { renderEmailTemplate } from "@/lib/email-template-render";
import { renderBroadcastHtml } from "@/lib/email";
import { SCL_POSTAL_ADDRESS_LINES } from "@/lib/email-postal-address";

const ADDRESS_HTML = SCL_POSTAL_ADDRESS_LINES.join("<br />");
const ADDRESS_TEXT = SCL_POSTAL_ADDRESS_LINES.join("\n");

/** How many footer rules a rendered message drew. */
function ruleCount(html: string): number {
  return html.match(/<hr /g)?.length ?? 0;
}

describe("the postal address every send signs off with", () => {
  it("closes a transactional template, with its own rule", () => {
    const { html, text } = renderEmailTemplate({
      body: "Confirm your email.\n\n{{button}}",
      actionLabel: "Verify email",
      actionUrl: "https://scl.test/verify?token=abc",
    });
    assert.ok(html.includes(ADDRESS_HTML));
    assert.ok(text.trimEnd().endsWith(ADDRESS_TEXT));
    // Nothing else opened the footer, so the address brings the only rule.
    assert.equal(ruleCount(html), 1);
  });

  it("closes an announcement below the opt-out, without a second rule", () => {
    const { html, text } = renderEmailTemplate({
      body: "News.\n\n{{button}}",
      actionLabel: "Go",
      actionUrl: "https://scl.test/",
      footerHtml:
        '<hr style="border:none;border-top:1px solid #eee;margin:28px 0" />\n<p><a href="https://scl.test/unsubscribe?token=abc">Unsubscribe from announcements</a></p>',
      footerText:
        "Unsubscribe from announcements: https://scl.test/unsubscribe?token=abc",
    });
    assert.ok(html.includes(ADDRESS_HTML));
    assert.ok(html.indexOf("Unsubscribe") < html.indexOf(ADDRESS_HTML));
    assert.equal(ruleCount(html), 1);
    assert.ok(text.trimEnd().endsWith(ADDRESS_TEXT));
  });

  it("closes a direct admin message and a roster broadcast alike", () => {
    const direct = renderBroadcastHtml({
      body: "A note just for you.",
      imageUrl: () => null,
    });
    assert.ok(direct.includes(ADDRESS_HTML));
    assert.equal(ruleCount(direct), 1);

    const roster = renderBroadcastHtml({
      body: "Roster news.",
      unsubscribeUrl: "https://scl.test/unsubscribe?token=abc",
      imageUrl: () => null,
    });
    assert.ok(roster.includes(ADDRESS_HTML));
    assert.ok(roster.indexOf("Unsubscribe") < roster.indexOf(ADDRESS_HTML));
    assert.equal(ruleCount(roster), 1);
  });

  it("carries the address the owner registered, not a paraphrase of it", () => {
    assert.deepEqual(
      [...SCL_POSTAL_ADDRESS_LINES],
      [
        "Sports Cappers Leaderboard",
        "5570 FM 423, Ste 250 #4219",
        "Frisco, TX 75036",
      ],
    );
  });
});
