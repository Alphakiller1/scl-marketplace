import { readFileSync } from "node:fs";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { renderEmailTemplate } from "@/lib/email-template-render";
import { renderBroadcastHtml } from "@/lib/email";
import { SCL_POSTAL_ADDRESS_LINES } from "@/lib/email-postal-address";
import { renderGradeRequestEmail } from "@/lib/grade-request-email";
import type { GradeRequestPickDetails } from "@/lib/grade-requests";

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

  it("closes a grade request to support, in both parts", () => {
    const details: GradeRequestPickDetails = {
      kind: "straight",
      id: "play_1",
      title: "Jabari Smith Jr Over 4.5 Rebounds",
      sport: "BASKETBALL",
      league: "NBA",
      market: "Rebounds",
      matchup: "Houston Rockets @ Atlanta Hawks",
      odds: "-115",
      stake: "1U",
      book: "DraftKings",
      outcome: "LOSS",
      profitUnits: -1,
      eventStartsAt: new Date("2026-12-13T00:00:00Z"),
      loggedAt: new Date("2026-12-12T00:00:00Z"),
      legs: [],
    };
    const message = renderGradeRequestEmail(
      {
        requestId: "req_1",
        type: "REGRADE",
        capper: {
          handle: "sharp",
          displayName: "Sharp",
          email: "sharp@example.com",
          userId: "user_1",
        },
        details,
        legId: null,
        commentary: "Box score shows 5 rebounds.",
        submittedAt: new Date("2026-12-15T00:00:00Z"),
      },
      "https://scl.test",
    );
    assert.ok(message.html.includes(ADDRESS_HTML));
    assert.ok(message.text.trimEnd().endsWith(ADDRESS_TEXT));
  });

  /**
   * The renderers above are covered by their own cases; these senders write
   * their HTML by hand, which is where the next notice will be written too.
   * Reading the source is what catches the one that forgets — a missing footer
   * is invisible from inside the admin tools, and only the recipient sees it.
   */
  it("is in every hand-written notice body in the mailer", () => {
    const source = readFileSync("src/lib/email.ts", "utf8");
    const literals = source
      .split("html: `")
      .slice(1)
      .map((piece) => piece.slice(0, piece.indexOf("`")));
    // Signup, affiliate signup, storefront message, support. A sender added
    // without the address fails here; one added with it raises this floor.
    assert.ok(
      literals.length >= 4,
      `expected the hand-written notices, found ${literals.length}`,
    );
    for (const literal of literals) {
      const heading =
        /<h2[^>]*>([^<]*)</.exec(literal)?.[1]?.trim() ?? literal.slice(0, 60);
      assert.match(
        literal,
        /postalAddressHtml/,
        `no postal address in: ${heading}`,
      );
    }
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
