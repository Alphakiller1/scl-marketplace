import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { requireAdmin } from "@/lib/session";
import {
  buildXAuthorizeUrl,
  generateXPkceState,
  serializeXPkceCookie,
  X_PKCE_COOKIE,
  xOAuthScopes,
  xRedirectUri,
} from "@/lib/x-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PKCE_MAX_AGE = 60 * 10;

/**
 * Start the X authorization flow for the SCL posting account.
 *
 * Admin-only, and deliberately a plain link rather than a background job: an
 * owner must be signed into X as @SportsCappersLB in the same browser when
 * they click it, because the consent screen binds the token to whoever is
 * logged in there. Getting that wrong mints a working token for the wrong
 * account, which is worse than failing.
 */
export async function GET(req: NextRequest) {
  await requireAdmin();

  const origin = req.nextUrl.origin;
  const clientId = process.env.X_CLIENT_ID?.trim();
  const clientSecret = process.env.X_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(
      new URL("/admin/recaps?x=not-configured", origin),
    );
  }

  const pkce = generateXPkceState();
  const cookieStore = await cookies();
  cookieStore.set(X_PKCE_COOKIE, serializeXPkceCookie(pkce, clientSecret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: PKCE_MAX_AGE,
    path: "/api/x",
  });

  return NextResponse.redirect(
    buildXAuthorizeUrl({
      clientId,
      redirectUri: xRedirectUri(origin),
      pkce,
      scopes: xOAuthScopes(),
    }),
  );
}
