/**
 * Owner-facing wording for the X OAuth callback's `?x=` outcomes.
 *
 * Kept out of the component so the mapping is testable, and so the callback
 * route's result codes have exactly one place that names them.
 */
export type RecapCallbackNotice = { tone: "ok" | "bad"; body: string };

const CALLBACK_NOTICES: Record<string, RecapCallbackNotice> = {
  connected: {
    tone: "ok",
    body: "X is connected. Scheduled recaps will post from now on — use Run now on a schedule to confirm it end to end.",
  },
  "connected-partial": {
    tone: "bad",
    body: "X is connected, but not every scope was granted. Check the scopes below; without `media` the graphic cannot be uploaded.",
  },
  denied: {
    tone: "bad",
    body: "The X consent screen was declined, so nothing was stored.",
  },
  "not-configured": {
    tone: "bad",
    body: "X_CLIENT_ID / X_CLIENT_SECRET are not set in this environment, so the connection could not be started.",
  },
  "state-missing": {
    tone: "bad",
    body: "The authorization round trip lost its state — usually a stale tab. Start the connection again from this page.",
  },
  "state-mismatch": {
    tone: "bad",
    body: "The callback state did not match the one this browser started with, so it was rejected. Start the connection again from this page.",
  },
  "exchange-failed": {
    tone: "bad",
    body: "X refused the token exchange. Check that the redirect URI registered on the X app matches this origin byte for byte.",
  },
};

/**
 * The banner for a callback result, or null when there is nothing to report.
 *
 * `reason` is provider text echoed through a query string, so it is truncated
 * rather than trusted to be short.
 */
export function recapCallbackNotice(
  code: string | undefined,
  handle: string | undefined,
  reason: string | undefined,
): RecapCallbackNotice | null {
  if (!code) return null;
  const notice = CALLBACK_NOTICES[code];
  if (!notice) return null;
  const extras = [
    handle ? `Posting as @${handle}.` : "",
    reason ? `Provider said: ${reason.slice(0, 160)}` : "",
  ].filter(Boolean);
  return extras.length
    ? { ...notice, body: `${notice.body} ${extras.join(" ")}` }
    : notice;
}
