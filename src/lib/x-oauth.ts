import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";

/**
 * Three-legged OAuth 2.0 for the SCL X account.
 *
 * Why this exists at all: the X developer portal's "Generate OAuth 2.0 Access
 * Token" dialog offers a FIXED menu of 20 scopes, and `media` is not one of
 * them. A token minted there can post text and nothing else — verified against
 * the live API on 2026-12-23, where one token with `tweet.write` got 200 on
 * /2/users/me and 403 on both /2/media/upload and /2/media/upload/initialize.
 *
 * The authorization server itself is not so limited. Its own discovery
 * document — https://api.x.com/.well-known/oauth-authorization-server — lists
 * 26 `scopes_supported`, `media` among them. So the scope is grantable; only
 * the portal shortcut cannot grant it. Running the real flow is the fix.
 *
 * Note the name. X's documentation calls this scope `media.write`. The
 * authorization server advertises `media`. The server wins, which is why
 * `X_OAUTH_SCOPES` exists: if X ever renames it, this is an env change rather
 * than a deploy.
 */

/** X advertises S256 only — `code_challenge_methods_supported: ["S256"]`. */
const CODE_CHALLENGE_METHOD = "S256";

export const X_AUTHORIZE_URL = "https://x.com/i/oauth2/authorize";
export const X_TOKEN_URL = "https://api.x.com/2/oauth2/token";

/**
 * What a recap post actually needs, and nothing more.
 *
 * `media` is the whole point of re-running this flow. `offline.access` buys the
 * refresh token, without which a two-hour access token is useless to a daily
 * cron. Deliberately absent: `dm.read` and `dm.write`, which the portal-minted
 * token carried — they grant the ability to read and send the account's direct
 * messages, and a recap graphic never needs that.
 */
export const DEFAULT_X_SCOPES = [
  "tweet.read",
  "tweet.write",
  "users.read",
  "media",
  "offline.access",
] as const;

export function xOAuthScopes(): string[] {
  const override = process.env.X_OAUTH_SCOPES?.trim();
  if (!override) return [...DEFAULT_X_SCOPES];
  const scopes = override.split(/[\s,]+/).filter(Boolean);
  return scopes.length > 0 ? scopes : [...DEFAULT_X_SCOPES];
}

export const X_PKCE_COOKIE = "x_oauth_pkce";

/** The redirect registered in the X app — it must match byte for byte. */
export function xRedirectUri(origin: string): string {
  const configured = process.env.X_OAUTH_REDIRECT_URI?.trim();
  return configured || new URL("/api/x/callback", origin).toString();
}

export type XPkceState = {
  state: string;
  verifier: string;
};

function base64url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

export function generateXPkceState(): XPkceState {
  return {
    state: base64url(randomBytes(24)),
    // RFC 7636 allows 43-128 chars; 64 random bytes lands at 86.
    verifier: base64url(randomBytes(64)),
  };
}

export function codeChallengeFor(verifier: string): string {
  return base64url(createHash("sha256").update(verifier).digest());
}

export function buildXAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  pkce: XPkceState;
  scopes?: string[];
}): string {
  const url = new URL(X_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", (input.scopes ?? xOAuthScopes()).join(" "));
  url.searchParams.set("state", input.pkce.state);
  url.searchParams.set("code_challenge", codeChallengeFor(input.pkce.verifier));
  url.searchParams.set("code_challenge_method", CODE_CHALLENGE_METHOD);
  return url.toString();
}

/**
 * The PKCE state rides to X and back in an httpOnly cookie. It is signed so a
 * tampered cookie cannot swap in an attacker's verifier; the `state` match is
 * what actually defeats CSRF, and the signature keeps that match honest.
 */
export function serializeXPkceCookie(pkce: XPkceState, secret: string): string {
  const payload = base64url(Buffer.from(JSON.stringify(pkce), "utf8"));
  const signature = createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${signature}`;
}

export function parseXPkceCookie(
  raw: string | undefined,
  secret: string,
): XPkceState | null {
  if (!raw) return null;
  const separator = raw.lastIndexOf(".");
  if (separator <= 0) return null;
  const payload = raw.slice(0, separator);
  const signature = raw.slice(separator + 1);
  const expected = createHmac("sha256", secret).update(payload).digest("hex");
  const given = Buffer.from(signature, "utf8");
  const want = Buffer.from(expected, "utf8");
  if (given.length !== want.length || !timingSafeEqual(given, want)) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as XPkceState).state === "string" &&
      typeof (parsed as XPkceState).verifier === "string"
    ) {
      return parsed as XPkceState;
    }
  } catch {
    return null;
  }
  return null;
}

export type XTokenExchange =
  | {
      ok: true;
      accessToken: string;
      refreshToken: string;
      expiresInSeconds: number;
      scope: string;
    }
  | { ok: false; error: string };

/**
 * Trade the authorization code for a token pair.
 *
 * Returns the granted `scope` verbatim rather than assuming the request was
 * honoured — X can grant less than you asked for, and a silently missing
 * `media` would otherwise surface much later as an opaque 403 on upload.
 */
export async function exchangeXAuthorizationCode(input: {
  code: string;
  verifier: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<XTokenExchange> {
  const basic = Buffer.from(`${input.clientId}:${input.clientSecret}`).toString(
    "base64",
  );

  let response: Response;
  try {
    response = await fetch(X_TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: input.redirectUri,
        code_verifier: input.verifier,
        client_id: input.clientId,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Token request failed",
    };
  }

  const payload = (await response.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!response.ok || !payload?.access_token) {
    return {
      ok: false,
      error:
        payload?.error_description ??
        payload?.error ??
        `HTTP ${response.status}`,
    };
  }
  if (!payload.refresh_token) {
    // Without offline.access there is no refresh token, and every scheduled
    // run would begin with an expired credential and no way to renew it.
    return {
      ok: false,
      error: "X returned no refresh token — offline.access was not granted.",
    };
  }

  return {
    ok: true,
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresInSeconds: payload.expires_in ?? 7200,
    scope: payload.scope ?? "",
  };
}

/** Scopes asked for but not granted, so the caller can say which are missing. */
export function missingScopes(
  granted: string,
  wanted: string[] = xOAuthScopes(),
): string[] {
  const have = new Set(granted.split(/[\s,]+/).filter(Boolean));
  return wanted.filter((scope) => !have.has(scope));
}
