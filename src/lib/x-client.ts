import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * Posting to X as the SCL account.
 *
 * OAuth 2.0 user context, because X disabled OAuth 1.0a for apps created on
 * or after 2026-12-01 and this app was created 2026-12-22. That choice is not
 * ours to revisit; what it forces is the token handling below.
 *
 * An access token lasts about two hours and recaps run daily, weekly and
 * monthly, so every scheduled post begins expired. Refreshing is therefore the
 * normal path, not an error path — and X rotates the refresh token on every
 * use, returning a new one and invalidating the old. Two consequences:
 *
 * - the rotating pair lives in `SocialToken`, never in environment variables,
 *   which cannot be rewritten at runtime;
 * - the new pair is written BEFORE it is used to post. A post that succeeded
 *   while the rotation was lost would leave the connection dead with no sign
 *   of why, and only a human clicking Generate in the X portal could fix it.
 */

export const X_PROVIDER = "X";
const TOKEN_URL = "https://api.x.com/2/oauth2/token";
const MEDIA_URL = "https://api.x.com/2/media/upload";
const POST_URL = "https://api.x.com/2/tweets";

/** Refresh this far before the stated expiry, so a slow run does not race it. */
const EXPIRY_MARGIN_MS = 5 * 60_000;

export type XPostResult =
  | { ok: true; postId: string; url: string }
  | { ok: false; error: string; needsReauthorize: boolean };

function clientCredentials() {
  const id = process.env.X_CLIENT_ID?.trim();
  const secret = process.env.X_CLIENT_SECRET?.trim();
  if (!id || !secret) return null;
  // Confidential client: X wants the pair as HTTP Basic on the token endpoint.
  return {
    id,
    secret,
    basic: Buffer.from(`${id}:${secret}`).toString("base64"),
  };
}

export function xConfigured(): boolean {
  return clientCredentials() !== null;
}

/**
 * A valid access token, refreshing and persisting the rotation if needed.
 *
 * Throws `XConnectionError` when only a human can fix it, so callers can tell
 * "try again later" from "the owners must re-authorize in the X portal".
 */
export class XConnectionError extends Error {
  readonly needsReauthorize: boolean;
  constructor(message: string, needsReauthorize: boolean) {
    super(message);
    this.name = "XConnectionError";
    this.needsReauthorize = needsReauthorize;
  }
}

async function currentAccessToken(): Promise<string> {
  const creds = clientCredentials();
  if (!creds) {
    throw new XConnectionError(
      "X_CLIENT_ID / X_CLIENT_SECRET are not set.",
      false,
    );
  }
  const row = await prisma.socialToken.findUnique({
    where: { provider: X_PROVIDER },
  });
  if (!row) {
    throw new XConnectionError(
      "No X connection is stored. Generate an access and refresh token in the X portal and seed it.",
      true,
    );
  }
  if (row.expiresAt.getTime() - EXPIRY_MARGIN_MS > Date.now()) {
    return row.accessToken;
  }

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${creds.basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: row.refreshToken,
      client_id: creds.id,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await response.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!response.ok || !payload?.access_token || !payload.refresh_token) {
    const detail =
      payload?.error_description ?? payload?.error ?? `HTTP ${response.status}`;
    // A rejected refresh token never recovers on its own: the stored pair is
    // spent or revoked, and the only cure is a new one from the portal.
    const fatal = response.status === 400 || response.status === 401;
    await prisma.socialToken
      .update({
        where: { provider: X_PROVIDER },
        data: { lastError: `Refresh failed: ${detail}`.slice(0, 500) },
      })
      .catch(() => undefined);
    throw new XConnectionError(`X token refresh failed: ${detail}`, fatal);
  }

  await prisma.socialToken.update({
    where: { provider: X_PROVIDER },
    data: {
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
      expiresAt: new Date(Date.now() + (payload.expires_in ?? 7200) * 1000),
      ...(payload.scope ? { scope: payload.scope } : {}),
      lastRefreshedAt: new Date(),
      lastError: null,
    },
  });
  return payload.access_token;
}

async function uploadMedia(
  image: Buffer,
  contentType: string,
  accessToken: string,
): Promise<string> {
  const form = new FormData();
  form.append(
    "media",
    new Blob([new Uint8Array(image)], { type: contentType }),
  );
  // GIFs are a different category to X, and sending one as tweet_image is
  // rejected. Everything else a recap or a camera roll produces is an image.
  form.append(
    "media_category",
    contentType.toLowerCase() === "image/gif" ? "tweet_gif" : "tweet_image",
  );
  const response = await fetch(MEDIA_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const payload = (await response.json().catch(() => null)) as {
    data?: { id?: string };
    id?: string;
    detail?: string;
    title?: string;
  } | null;
  const id = payload?.data?.id ?? payload?.id;
  if (!response.ok || !id) {
    const detail =
      payload?.detail ?? payload?.title ?? `HTTP ${response.status}`;
    // 403 here is almost always a token minted without the `media` scope.
    // Note the name: X's authorization server advertises `media`, not
    // `media.write` -- the docs say the latter, the token endpoint does not
    // accept it. Verified against /.well-known/oauth-authorization-server.
    throw new XConnectionError(
      `X media upload failed: ${detail}`,
      response.status === 403,
    );
  }
  return id;
}

/**
 * Post text, optionally with one image. Never throws.
 *
 * The image is optional because an ad-hoc post may be text only, while a
 * recap always carries its graphic. One function for both so there is a
 * single place where a post is actually made, and therefore a single place
 * where a billing or scope failure is interpreted.
 */
export async function postToX(input: {
  text: string;
  image?: { buffer: Buffer; contentType: string };
}): Promise<XPostResult> {
  try {
    const accessToken = await currentAccessToken();
    const mediaId = input.image
      ? await uploadMedia(
          input.image.buffer,
          input.image.contentType,
          accessToken,
        )
      : null;
    const response = await fetch(POST_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text: input.text,
        ...(mediaId ? { media: { media_ids: [mediaId] } } : {}),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const payload = (await response.json().catch(() => null)) as {
      data?: { id?: string };
      detail?: string;
      title?: string;
    } | null;
    const id = payload?.data?.id;
    if (!response.ok || !id) {
      const detail =
        payload?.detail ?? payload?.title ?? `HTTP ${response.status}`;
      return {
        ok: false,
        error: `X post failed: ${detail}`,
        // 402 is "credits depleted" — the owners must top up the pay-per-use
        // balance. 403 is a scope the token was never granted. Neither is
        // something a retry fixes.
        needsReauthorize: response.status === 403,
      };
    }
    const row = await prisma.socialToken
      .findUnique({
        where: { provider: X_PROVIDER },
        select: { accountHandle: true },
      })
      .catch(() => null);
    const handle = row?.accountHandle ?? "i";
    return {
      ok: true,
      postId: id,
      url: `https://x.com/${handle}/status/${id}`,
    };
  } catch (error) {
    if (error instanceof XConnectionError) {
      return {
        ok: false,
        error: error.message,
        needsReauthorize: error.needsReauthorize,
      };
    }
    const reason = error instanceof Error ? error.message : "post threw";
    return {
      ok: false,
      error: `X post failed: ${reason}`,
      needsReauthorize: false,
    };
  }
}

/** Post one recap graphic with its caption. Never throws. */
export async function postRecapToX(input: {
  text: string;
  png: Buffer;
}): Promise<XPostResult> {
  return postToX({
    text: input.text,
    image: { buffer: input.png, contentType: "image/png" },
  });
}
