/**
 * The postal address every outgoing SCL email signs off with.
 *
 * A physical mailing address is what CAN-SPAM requires of commercial mail, and
 * the mailbox providers that decide inbox versus promotions look for one too —
 * so it closes transactional mail as well, rather than only the announcements.
 * It lives here, in one place, because an address that appears on some sends
 * and not others is the failure mode: there is no way to notice from inside the
 * admin tools which path forgot it.
 *
 * The lines are plain text and contain no markup, so they are safe to drop into
 * HTML as-is — the escaping cost of a literal is a false sense of rigour.
 */

export const SCL_POSTAL_ADDRESS_LINES = [
  "Sports Cappers Leaderboard",
  "5570 FM 423, Ste 250 #4219",
  "Frisco, TX 75036",
] as const;

/** The rule that separates a message from its footer region. */
export const EMAIL_FOOTER_RULE_HTML =
  '<hr style="border:none;border-top:1px solid #eee;margin:28px 0" />';

/**
 * @param rule Draw the separating rule above the address. Pass `false` when the
 * caller already opened the footer region (the announcements opt-out does), so
 * the message does not come out with two rules stacked under it.
 */
export function postalAddressHtml({ rule }: { rule: boolean }): string {
  const address = `<p style="color:#666;font-size:12px;line-height:1.5;margin:10px 0 0">${SCL_POSTAL_ADDRESS_LINES.join("<br />")}</p>`;
  return rule ? `${EMAIL_FOOTER_RULE_HTML}\n${address}` : address;
}

export function postalAddressText(): string {
  return SCL_POSTAL_ADDRESS_LINES.join("\n");
}
