"use server";

import { signOut } from "@/auth";
import { getSafeCallbackPath } from "@/lib/auth-routing";

/**
 * End whatever session this browser holds, then go to `next` (a same-origin
 * path, normally `/login?...`).
 *
 * Used by the verify screen: a capper who verifies in a browser that is still
 * signed in as another account (an admin, or another of their own handles)
 * must not be carried into that account's workspace by "Continue to log in".
 */
export async function signOutAndContinue(formData: FormData) {
  const next =
    getSafeCallbackPath(String(formData.get("next") ?? "")) ?? "/login";
  await signOut({ redirectTo: next });
}
