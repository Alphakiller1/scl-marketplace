import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { X_PROVIDER } from "@/lib/x-client";
import {
  exchangeXAuthorizationCode,
  missingScopes,
  parseXPkceCookie,
  X_PKCE_COOKIE,
  xRedirectUri,
} from "@/lib/x-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function back(origin: string, query: Record<string, string>) {
  const url = new URL("/admin/recaps", origin);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }
  return NextResponse.redirect(url);
}

/**
 * X OAuth callback — exchanges the code and stores the rotating token pair.
 *
 * The stored row is the single source of truth for posting; `x-client.ts`
 * refreshes from it and writes the rotation back. Writing a pair here that is
 * missing `media` is allowed but recorded in `lastError`, because a connection
 * that can post text is still worth having while the owners sort the scope —
 * what is not acceptable is discovering the gap later from an opaque 403.
 */
export async function GET(req: NextRequest) {
  await requireAdmin();

  const origin = req.nextUrl.origin;
  const params = req.nextUrl.searchParams;
  const clientId = process.env.X_CLIENT_ID?.trim();
  const clientSecret = process.env.X_CLIENT_SECRET?.trim();

  const cookieStore = await cookies();
  const raw = cookieStore.get(X_PKCE_COOKIE)?.value;
  cookieStore.set(X_PKCE_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/api/x",
  });

  if (!clientId || !clientSecret) {
    return back(origin, { x: "not-configured" });
  }

  const denied = params.get("error");
  if (denied) {
    return back(origin, {
      x: "denied",
      reason: (params.get("error_description") || denied).slice(0, 160),
    });
  }

  const pkce = parseXPkceCookie(raw, clientSecret);
  const code = params.get("code");
  const state = params.get("state");
  if (!pkce || !code || !state) {
    return back(origin, { x: "state-missing" });
  }
  if (state !== pkce.state) {
    // Either a stale tab or a forged callback; both end here.
    return back(origin, { x: "state-mismatch" });
  }

  const exchanged = await exchangeXAuthorizationCode({
    code,
    verifier: pkce.verifier,
    redirectUri: xRedirectUri(origin),
    clientId,
    clientSecret,
  });
  if (!exchanged.ok) {
    console.error(`[x/callback] token exchange failed: ${exchanged.error}`);
    return back(origin, {
      x: "exchange-failed",
      reason: exchanged.error.slice(0, 160),
    });
  }

  // Confirm which account consented before storing anything. A token is not
  // self-describing, and posting recaps as the wrong handle is unrecoverable.
  let accountId: string | null = null;
  let accountHandle: string | null = null;
  try {
    const me = await fetch("https://api.x.com/2/users/me", {
      headers: { Authorization: `Bearer ${exchanged.accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await me.json().catch(() => null)) as {
      data?: { id?: string; username?: string };
    } | null;
    accountId = body?.data?.id ?? null;
    accountHandle = body?.data?.username ?? null;
  } catch {
    // Non-fatal: the pair is good even if this probe failed.
  }

  const absent = missingScopes(exchanged.scope);
  const lastError =
    absent.length > 0
      ? `Granted scopes are missing: ${absent.join(", ")}. ` +
        (absent.includes("media")
          ? "Recap graphics cannot be uploaded without `media`."
          : "")
      : null;

  const expiresAt = new Date(Date.now() + exchanged.expiresInSeconds * 1000);
  await prisma.socialToken.upsert({
    where: { provider: X_PROVIDER },
    create: {
      provider: X_PROVIDER,
      accountId,
      accountHandle,
      accessToken: exchanged.accessToken,
      refreshToken: exchanged.refreshToken,
      expiresAt,
      scope: exchanged.scope,
      lastRefreshedAt: new Date(),
      lastError,
    },
    update: {
      accountId,
      accountHandle,
      accessToken: exchanged.accessToken,
      refreshToken: exchanged.refreshToken,
      expiresAt,
      scope: exchanged.scope,
      lastRefreshedAt: new Date(),
      lastError,
    },
  });

  revalidatePath("/admin/recaps");
  return back(origin, {
    x: absent.length > 0 ? "connected-partial" : "connected",
    ...(accountHandle ? { handle: accountHandle } : {}),
    ...(absent.length > 0 ? { missing: absent.join(",") } : {}),
  });
}
